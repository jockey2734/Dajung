import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

// Title band for the themed pages (찻장·자료·정보): a pale band in the page
// colour with an icon chip, the serif page title, a short description and an
// optional action. The colours come from page-theme.tsx through primary.
// 테마 페이지(찻장·자료·정보)의 제목 띠: 페이지 색의 옅은 띠에 아이콘 칩, 명조
// 페이지 제목, 짧은 설명, 선택 동작. 색은 page-theme.tsx가 primary로 준다.
export function PageHeader({
  icon: Icon,
  title,
  children,
  action,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-3 rounded-xl bg-primary-soft px-5 py-4 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span
          aria-hidden
          className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground"
        >
          <Icon className="size-[18px]" />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-heading-1 font-bold text-ink">{title}</h1>
          {children && <div className="flex flex-col gap-0.5 text-body-sm text-mocha">{children}</div>}
        </div>
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </header>
  );
}
