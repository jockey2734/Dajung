"use client";

import { useState } from "react";
import { Shield } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TransferTab } from "@/components/admin/transfer-tab";
import { AccountsTab } from "@/components/admin/accounts-tab";
import { InvitationsTab } from "@/components/admin/invitations-tab";
import { QuotaTab } from "@/components/admin/quota-tab";
import { RosterTab } from "@/components/admin/roster-tab";
import { DocsTab } from "@/components/admin/docs-tab";
import { SharedFilesTab } from "@/components/admin/shared-files-tab";
import { DownloadsTab } from "@/components/admin/downloads-tab";
import { SystemTab } from "@/components/admin/system-tab";
import { ChatsTab } from "@/components/admin/chats-tab";
import { FeedbackTab } from "@/components/admin/feedback-tab";
import { AdminPulse } from "@/components/admin/admin-pulse";
import { useAdmin } from "@/lib/use-admin";
import { useEdgeFade } from "@/lib/use-edge-fade";
import { cn } from "@/lib/utils";
import type { Role } from "@/types/admin";

// Full tab surface (webapp-spec S20+S21): 권한 이양·계정·질문 한도 (2026-12-08)·
// 통과번호·학기별 명단·문서·공유 파일·내려받기 기록 (ADR-042, 2026-12-25),
// 시스템 = owner-only backup status.
// 전체 탭 구성 (webapp-spec S20+S21): 권한 이양·계정·질문 한도 (2026-12-08)·
// 통과번호·학기별 명단·문서·공유 파일·내려받기 기록 (ADR-042, 2026-12-25),
// 시스템 = owner 전용 백업 상태.
export function AdminShell({ viewerId, viewerRole }: { viewerId: string; viewerRole: Role }) {
  // Fade the edge that still hides content, so a cut pill reads as "swipe for more" (운하 2026-12-23).
  // 아직 숨은 내용이 있는 끝을 흐려, 잘린 알약이 "밀면 더 있음"으로 읽히게 한다 (운하 2026-12-23).
  const tabsFade = useEdgeFade<HTMLDivElement>();
  const {
    users,
    president,
    transfers,
    loading,
    error,
    transferPresident,
    updateUser,
    changeRole,
    resetPassword,
  } = useAdmin();

  // 미처리 👎: seeded by the pulse, kept current by the 피드백 tab (운하 2026-12-13).
  // 미처리 👎: 현황 줄이 처음 채우고 피드백 탭이 최신으로 유지한다 (운하 2026-12-13).
  const [unresolved, setUnresolved] = useState(0);

  if (loading && users.length === 0) {
    return <div className="p-8 text-center text-taupe">로딩 중...</div>;
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4 sm:p-6">
      <PageHeader icon={Shield} title="관리자">
        <p>부원과 접근, 자료와 시스템을 한곳에서 관리합니다.</p>
      </PageHeader>
      <AdminPulse users={users} owner={viewerRole === "owner"} onUnresolved={setUnresolved} />
      {error && (
        <div className="rounded-md border border-semantic-error/20 bg-semantic-error-soft p-3 text-sm text-semantic-error">
          {error}
        </div>
      )}
      <Tabs defaultValue="transfer">
        {/* justify-start: centred tabs that overflow cut off the first tab on phones.
            justify-start: 넘치는 탭을 가운데 정렬하면 휴대폰에서 첫 탭이 잘린다. */}
        <TabsList ref={tabsFade.ref} onScroll={tabsFade.onScroll} className={cn("overflow-x-auto", tabsFade.fadeClass)}>
          <TabsTrigger value="transfer">권한 이양</TabsTrigger>
          <TabsTrigger value="accounts">계정</TabsTrigger>
          <TabsTrigger value="quota">질문 한도</TabsTrigger>
          <TabsTrigger value="invitations">통과번호</TabsTrigger>
          <TabsTrigger value="roster">학기별 명단</TabsTrigger>
          {/* People and access on the left, content and system on the right (2026-12-13).
              왼쪽은 사람·접근, 오른쪽은 자료·시스템 (2026-12-13). */}
          <span aria-hidden data-tab-divider className="mx-1 h-4 w-px shrink-0 self-center bg-hairline-strong" />
          <TabsTrigger value="docs">문서</TabsTrigger>
          {/* Owner and 회장 pick 공유 파일 and read the download record (ADR-042, 운하 2026-12-25).
              owner와 회장이 공유 파일을 고르고 내려받기 기록을 본다 (ADR-042, 운하 2026-12-25). */}
          <TabsTrigger value="shared">공유 파일</TabsTrigger>
          <TabsTrigger value="downloads">내려받기 기록</TabsTrigger>
          {/* Owner only: the privacy notice says only the operator reads others' chats.
              owner 전용: 개인정보 안내상 다른 사람의 대화는 운영자만 본다. */}
          {viewerRole === "owner" && <TabsTrigger value="chats">대화</TabsTrigger>}
          {viewerRole === "owner" && (
            <TabsTrigger value="feedback" aria-label={unresolved > 0 ? `피드백, 미처리 ${unresolved}개` : undefined}>
              피드백
              {unresolved > 0 && (
                <span
                  data-unresolved-badge
                  className="ml-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-semantic-error px-1 text-[11px] leading-none font-semibold text-on-error tabular-nums"
                >
                  {unresolved > 99 ? "99+" : unresolved}
                </span>
              )}
            </TabsTrigger>
          )}
          {viewerRole === "owner" && <TabsTrigger value="system">시스템</TabsTrigger>}
        </TabsList>
        <TabsContent value="transfer" className="pt-2">
          <TransferTab
            viewerRole={viewerRole}
            president={president}
            users={users}
            transfers={transfers}
            onTransfer={transferPresident}
          />
        </TabsContent>
        <TabsContent value="accounts" className="pt-2">
          <AccountsTab
            viewerId={viewerId}
            viewerRole={viewerRole}
            users={users}
            onUpdate={updateUser}
            onResetPassword={resetPassword}
            onChangeRole={changeRole}
          />
        </TabsContent>
        <TabsContent value="quota" className="pt-2">
          <QuotaTab />
        </TabsContent>
        <TabsContent value="invitations" className="pt-2">
          <InvitationsTab />
        </TabsContent>
        <TabsContent value="roster" className="pt-2">
          <RosterTab users={users} />
        </TabsContent>
        <TabsContent value="docs" className="pt-2">
          <DocsTab />
        </TabsContent>
        <TabsContent value="shared" className="pt-2">
          <SharedFilesTab />
        </TabsContent>
        <TabsContent value="downloads" className="pt-2">
          <DownloadsTab />
        </TabsContent>
        {viewerRole === "owner" && (
          <TabsContent value="chats" className="pt-2">
            {/* The api leaves out the viewer's own chats, so leave them out of the filter too.
                본인 대화는 api가 빼므로 사람 고르기에서도 뺀다. */}
            <ChatsTab users={users.filter((user) => user.id !== viewerId)} />
          </TabsContent>
        )}
        {viewerRole === "owner" && (
          <TabsContent value="feedback" className="pt-2">
            <FeedbackTab onUnresolvedChange={setUnresolved} />
          </TabsContent>
        )}
        {viewerRole === "owner" && (
          <TabsContent value="system" className="pt-2">
            <SystemTab />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
