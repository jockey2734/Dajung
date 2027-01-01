"""The embedder: ONNX Runtime path, the torch fallback, and which one is loaded.

임베더: ONNX Runtime 경로, torch 대체 경로, 그리고 어느 쪽이 올라가는가.
No model file, no torch: the session, the tokenizer and the sparse head are small stand-ins.
모델 파일도 torch도 쓰지 않는다. 세션·토크나이저·sparse 머리는 작은 대역이다.
"""

from __future__ import annotations

import sys
import types
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from api.app.core.config import settings
from api.app.rag import embedder
from api.app.rag.embedder import EmbeddingResult, _OnnxBackend, _TorchBackend

# Token ids of the stand-in vocabulary: the four special tokens, then words.
# 대역 어휘의 토큰 id: 특수 토큰 넷, 그다음 낱말.
_SPECIAL = frozenset({0, 1, 2, 3})


@pytest.fixture(autouse=True)
def _fresh_backend() -> Iterator[None]:
    embedder._load_backend.cache_clear()
    yield
    embedder._load_backend.cache_clear()


class _Tokenizer:
    def __init__(self, table: dict[str, list[int]]) -> None:
        self._table = table
        self.options: list[dict[str, Any]] = []

    def __call__(self, text: str, **options: Any) -> dict[str, list[int]]:
        self.options.append(options)
        return {"input_ids": self._table[text]}


class _Session:
    """Hidden state of a token is [first, 0.0]; with weight [1, 0] its weight is `first`.

    토큰의 hidden state는 [first, 0.0]. 가중치 [1, 0]이면 토큰 가중치가 `first`다.
    """

    def __init__(self, first: dict[tuple[int, ...], list[float]], sentence: list[float]) -> None:
        self._first = first
        self._sentence = sentence
        self.calls: list[dict[str, Any]] = []

    def run(self, outputs: list[str], feeds: dict[str, Any]) -> list[Any]:
        assert outputs == ["token_embeddings", "sentence_embedding"]
        self.calls.append(feeds)
        ids = tuple(int(i) for i in feeds["input_ids"][0])
        states = np.array([[[value, 0.0] for value in self._first[ids]]], dtype=np.float32)
        return [states, np.array([self._sentence], dtype=np.float32)]


def _backend(session: _Session, table: dict[str, list[int]], bias: float = 0.0) -> _OnnxBackend:
    weight = np.array([1.0, 0.0], dtype=np.float32)
    return _OnnxBackend(_Tokenizer(table), session, weight, bias, _SPECIAL)


def test_sparse_keeps_the_largest_weight_of_a_token_and_skips_special_tokens() -> None:
    # <s> 커피 원두 커피 보관 커피 </s>: 커피(10) appears three times and its largest weight
    # is the middle one; 보관(12) scores below zero.
    # <s> 커피 원두 커피 보관 커피 </s>: 커피(10)가 세 번 나오고 가운데 것이 가장 크다.
    # 보관(12)은 0보다 작다.
    ids = [0, 10, 11, 10, 12, 10, 2]
    session = _Session({tuple(ids): [5.0, 0.25, 0.625, 0.75, -0.125, 0.5, 4.0]}, [3.0, 4.0])

    result = _backend(session, {"글": ids}).encode(["글"])[0]

    assert result.sparse == {10: 0.75, 11: 0.625}


def test_bias_is_added_before_weights_below_zero_are_dropped() -> None:
    ids = [0, 10, 11, 2]
    session = _Session({tuple(ids): [5.0, 0.25, 0.75, 4.0]}, [3.0, 4.0])

    result = _backend(session, {"글": ids}, bias=-0.5).encode(["글"])[0]

    assert result.sparse == {11: 0.25}


def test_dense_vector_has_length_one() -> None:
    ids = [0, 10, 2]
    session = _Session({tuple(ids): [0.0, 1.0, 0.0]}, [3.0, 4.0])

    result = _backend(session, {"글": ids}).encode(["글"])[0]

    assert result.dense == pytest.approx([0.6, 0.8])


def test_a_long_text_is_cut_at_512_tokens_as_the_torch_path_cuts_it() -> None:
    ids = [0, 10, 2]
    backend = _backend(_Session({tuple(ids): [0.0, 1.0, 0.0]}, [3.0, 4.0]), {"글": ids})

    backend.encode(["글"])

    assert backend._tokenizer.options == [{"truncation": True, "max_length": 512}]


def test_each_text_runs_alone_and_results_keep_their_order() -> None:
    table = {"짧다": [0, 10, 2], "조금 더 긴 글": [0, 10, 11, 12, 13, 2], "중간": [0, 11, 12, 2]}
    first = {tuple(ids): [0.0] + [1.0] * (len(ids) - 2) + [0.0] for ids in table.values()}
    session = _Session(first, [1.0, 0.0])

    results = _backend(session, table).encode(list(table))

    # One run per text, each exactly as long as its own tokens: nothing is padded.
    # 글마다 한 번씩, 각자 자기 토큰 길이만큼: 채우는 자리가 없다.
    assert [call["input_ids"].shape for call in session.calls] == [(1, 3), (1, 6), (1, 4)]
    for call in session.calls:
        assert call["input_ids"].dtype == np.int64
        assert call["attention_mask"].dtype == np.int64
        assert call["attention_mask"].tolist() == [[1] * call["input_ids"].shape[1]]
    assert [sorted(result.sparse) for result in results] == [[10], [10, 11, 12, 13], [11, 12]]


def test_torch_backend_sends_the_texts_in_one_call_and_converts_the_output() -> None:
    class _Model:
        def __init__(self) -> None:
            self.calls: list[tuple[list[str], dict[str, Any]]] = []

        def encode(self, texts: list[str], **kwargs: Any) -> dict[str, Any]:
            self.calls.append((texts, kwargs))
            return {
                "dense_vecs": np.array([[0.6, 0.8], [1.0, 0.0]], dtype=np.float32),
                "lexical_weights": [{"10": np.float32(0.5)}, {"11": np.float32(0.25)}],
            }

    model = _Model()

    results = _TorchBackend(model).encode(["가", "나"])

    assert model.calls == [
        (["가", "나"], {"return_dense": True, "return_sparse": True, "return_colbert_vecs": False})
    ]
    assert results[0].dense == pytest.approx([0.6, 0.8])
    assert results[0].sparse == {10: 0.5}
    assert results[1].sparse == {11: 0.25}


class _Stub:
    def __init__(self, name: str) -> None:
        self.name = name

    def encode(self, texts: list[str]) -> list[EmbeddingResult]:
        return [EmbeddingResult(dense=[1.0], sparse={len(text): 1.0}) for text in texts]


def _never(model_name: str) -> Any:
    raise AssertionError("this loader must not run")


def test_onnx_is_loaded_by_default(monkeypatch: pytest.MonkeyPatch) -> None:
    onnx = _Stub("onnx")
    monkeypatch.setattr(settings, "embed_backend", "onnx")
    monkeypatch.setattr(embedder, "_load_onnx", lambda model_name: onnx)
    monkeypatch.setattr(embedder, "_load_torch", _never)

    assert embedder._load_backend() is onnx


def test_torch_is_loaded_when_onnx_cannot_be(monkeypatch: pytest.MonkeyPatch) -> None:
    def _missing(model_name: str) -> Any:
        raise FileNotFoundError("onnx/model.onnx")

    torch = _Stub("torch")
    monkeypatch.setattr(settings, "embed_backend", "onnx")
    monkeypatch.setattr(embedder, "_load_onnx", _missing)
    monkeypatch.setattr(embedder, "_load_torch", lambda model_name: torch)

    assert embedder._load_backend() is torch


def test_torch_setting_never_touches_onnx(monkeypatch: pytest.MonkeyPatch) -> None:
    torch = _Stub("torch")
    monkeypatch.setattr(settings, "embed_backend", "torch")
    monkeypatch.setattr(embedder, "_load_onnx", _never)
    monkeypatch.setattr(embedder, "_load_torch", lambda model_name: torch)

    assert embedder._load_backend() is torch


def test_embedder_keeps_its_two_calls(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "embed_backend", "onnx")
    monkeypatch.setattr(embedder, "_load_onnx", lambda model_name: _Stub("onnx"))

    model = embedder.Embedder()

    assert [result.sparse for result in model.encode(["가", "나다"])] == [{1: 1.0}, {2: 1.0}]
    assert model.encode_query("가나다").sparse == {3: 1.0}


# --- loading from a model folder ---


class _Tensor:
    def __init__(self, values: list[Any]) -> None:
        self._values = np.array(values, dtype=np.float32)

    def numpy(self) -> Any:
        return self._values


class _OrtSession:
    created: list[_OrtSession] = []
    output_names = ["token_embeddings", "sentence_embedding"]

    def __init__(self, path: str, options: Any, providers: list[str]) -> None:
        self.path = path
        self.threads = options.intra_op_num_threads
        self.providers = providers
        self.feeds: list[dict[str, Any]] = []
        _OrtSession.created.append(self)

    def get_outputs(self) -> list[Any]:
        return [types.SimpleNamespace(name=name) for name in self.output_names]

    def run(self, outputs: list[str], feeds: dict[str, Any]) -> list[Any]:
        self.feeds.append(feeds)
        ids = feeds["input_ids"][0]
        states = np.array([[[float(i) / 10, 0.0] for i in ids]], dtype=np.float32)
        return [states, np.array([[3.0, 4.0]], dtype=np.float32)]


class _WordTokenizer:
    """Stand-in for the transformers tokenizer: <s> words </s>, unknown words as <unk>.

    transformers 토크나이저의 대역: <s> 낱말들 </s>, 모르는 낱말은 <unk>.
    """

    cls_token_id, pad_token_id, eos_token_id, unk_token_id = 0, 1, 2, 3
    _vocab = {"커피": 4, "원두": 5}
    loaded_from: list[str] = []

    @classmethod
    def from_pretrained(cls, folder: str) -> _WordTokenizer:
        cls.loaded_from.append(folder)
        return cls()

    def __call__(self, text: str, truncation: bool, max_length: int) -> dict[str, list[int]]:
        assert truncation
        words = [self._vocab.get(word, self.unk_token_id) for word in text.split()]
        return {"input_ids": [0, *words[: max_length - 2], 2]}


@pytest.fixture
def model_folder(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """A model folder path; the tokenizer, the graph and torch are stand-ins.

    모델 폴더 경로. 토크나이저, 그래프, torch는 대역이다.
    """
    import onnxruntime

    def _load(path: Path, map_location: str, weights_only: bool) -> dict[str, _Tensor]:
        assert path == tmp_path / "sparse_linear.pt"
        assert weights_only
        return {"weight": _Tensor([[1.0, 0.0]]), "bias": _Tensor([0.0])}

    monkeypatch.setattr(_WordTokenizer, "loaded_from", [])
    monkeypatch.setitem(
        sys.modules, "transformers", types.SimpleNamespace(AutoTokenizer=_WordTokenizer)
    )
    monkeypatch.setitem(sys.modules, "torch", types.SimpleNamespace(load=_load))
    monkeypatch.setattr(_OrtSession, "created", [])
    monkeypatch.setattr(_OrtSession, "output_names", ["token_embeddings", "sentence_embedding"])
    monkeypatch.setattr(onnxruntime, "InferenceSession", _OrtSession)
    return tmp_path


def test_load_onnx_reads_the_folder_and_runs_on_cpu(
    model_folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "embed_onnx_threads", 6)

    backend = embedder._load_onnx(str(model_folder))

    session = _OrtSession.created[0]
    # The tokenizer comes from the same folder, loaded the way FlagEmbedding loads it.
    # 토크나이저는 같은 폴더에서, FlagEmbedding이 올리는 방법으로 올린다.
    assert _WordTokenizer.loaded_from == [str(model_folder)]
    assert session.path == str(model_folder / "onnx" / "model.onnx")
    assert session.threads == 6
    assert session.providers == ["CPUExecutionProvider"]
    # 커피(4) twice, 원두(5) once, an unknown word (3, skipped), and <s>/</s> skipped.
    # 커피(4) 두 번, 원두(5) 한 번, 모르는 낱말(3, 제외), <s>·</s> 제외.
    result = backend.encode(["커피 원두 커피 홍차"])[0]
    assert result.sparse == pytest.approx({4: 0.4, 5: 0.5})
    assert result.dense == pytest.approx([0.6, 0.8])


def test_loaded_backend_sends_at_most_512_tokens_to_the_graph(model_folder: Path) -> None:
    backend = embedder._load_onnx(str(model_folder))

    backend.encode([" ".join(["커피"] * 600)])

    ids = _OrtSession.created[0].feeds[-1]["input_ids"][0].tolist()
    assert len(ids) == 512
    assert (ids[0], ids[-1]) == (0, 2)


def test_zero_threads_leaves_the_count_to_the_library(
    model_folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "embed_onnx_threads", 0)

    embedder._load_onnx(str(model_folder))

    assert _OrtSession.created[0].threads == 0


def test_an_unexpected_graph_falls_back_to_torch(
    model_folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    torch = _Stub("torch")
    monkeypatch.setattr(settings, "embed_backend", "onnx")
    monkeypatch.setattr(_OrtSession, "output_names", ["last_hidden_state"])
    monkeypatch.setattr(embedder, "_load_torch", lambda model_name: torch)

    assert embedder._load_backend(str(model_folder)) is torch
