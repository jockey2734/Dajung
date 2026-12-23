import type { Components, Options } from "react-markdown";
import remarkCjkFriendly from "remark-cjk-friendly/parseOnly";
import remarkCjkFriendlyGfmStrikethrough from "remark-cjk-friendly-gfm-strikethrough/parseOnly";
import remarkGfm from "remark-gfm";

// Shared Markdown settings for all six ReactMarkdown places (운하 2026-12-21):
// GFM tables and autolinks, but a single tilde stays text so ranges like
// "80~90도에서 2~3분" are not struck through.
// 여섯 ReactMarkdown 자리의 공통 설정 (운하 2026-12-21): GFM 표·자동 링크를 쓰되
// 홑 물결은 글자로 둔다("80~90도에서 2~3분"이 취소선이 되지 않게).
//
// Bold next to Korean (2026-12-24): plain CommonMark shows "**50~70℃**를" with its
// asterisks, because a ** after a symbol or bracket only closes before a space or
// punctuation, never before a particle. remark-cjk-friendly eases that rule next to
// CJK letters only; its strikethrough partner does the same for ~~. The partner must
// come after remark-gfm and also needs singleTilde: false, or ranges strike through again.
// 한국어 옆 굵게 (2026-12-24): 기본 CommonMark에서는 "**50~70℃**를"의 별표가 그대로 보인다.
// 기호나 괄호 뒤의 **는 빈칸이나 문장 부호 앞에서만 닫히고, 조사 앞에서는 닫히지 않기 때문이다.
// remark-cjk-friendly는 한중일 글자 옆에서만 이 규칙을 푼다. 취소선 짝 플러그인은 ~~에 같은
// 일을 하는데, remark-gfm 뒤에 두고 singleTilde: false도 줘야 범위가 다시 취소선이 되지 않는다.
export const MARKDOWN_PLUGINS: NonNullable<Options["remarkPlugins"]> = [
  [remarkGfm, { singleTilde: false }],
  remarkCjkFriendly,
  [remarkCjkFriendlyGfmStrikethrough, { singleTilde: false }],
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
