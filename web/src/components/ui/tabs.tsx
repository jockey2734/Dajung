"use client"

import * as React from "react"
import { Tabs as TabsPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"

function Tabs({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      className={cn("flex flex-col gap-2", className)}
      {...props}
    />
  )
}

function TabsList({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn(
        // Underline tabs (운하 2026-12-15, admin is the only user): a 1px hairline under the
        // whole row, drawn as an inset shadow so overflow-x scrolling never clips it.
        // 밑줄 탭 (운하 2026-12-15, 쓰는 곳은 관리자뿐): 줄 전체 아래 1px 선. overflow-x
        // 스크롤에 잘리지 않게 inset 그림자로 그린다.
        "flex w-full items-stretch gap-1 text-taupe shadow-[inset_0_-1px_0_var(--color-hairline)]",
        className
      )}
      {...props}
    />
  )
}

function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        "inline-flex h-10 shrink-0 items-center justify-center gap-1.5 border-b-2 border-transparent px-3 text-body-sm font-medium whitespace-nowrap text-taupe transition-colors hover:text-ink focus-visible:rounded-t-md focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 data-[state=active]:border-espresso data-[state=active]:font-semibold data-[state=active]:text-ink [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    />
  )
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn("flex-1 outline-none", className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent }
