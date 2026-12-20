import type { Components, Options } from "react-markdown";
import remarkGfm from "remark-gfm";

// Shared Markdown settings for all six ReactMarkdown places (운하 2026-12-21):
// GFM tables and autolinks, but a single tilde stays text so ranges like
// "80~90도에서 2~3분" are not struck through.
// 여섯 ReactMarkdown 자리의 공통 설정 (운하 2026-12-21): GFM 표·자동 링크를 쓰되
// 홑 물결은 글자로 둔다("80~90도에서 2~3분"이 취소선이 되지 않게).
export const MARKDOWN_PLUGINS: NonNullable<Options["remarkPlugins"]> = [
  [remarkGfm, { singleTilde: false }],
];

// A table scrolls sideways inside its own box on narrow screens.
// 좁은 화면에서 표만 자기 상자 안에서 가로로 스크롤한다.
export const MARKDOWN_COMPONENTS: Components = {
  table(props) {
    const { node, ...rest } = props;
    void node;
    return (
      <div className="markdown-table">
        <table {...rest} />
      </div>
    );
  },
};
