"use client";

import { useEffect, useState } from "react";
import { WAIT_CARD_HEADINGS, buildDeck, pantryCard, type WaitCard } from "@/lib/wait-cards";
import type { PantryListResponse } from "@/types/pantry";

// A quick answer never shows a card; a slow one rotates through the deck.
// 빠른 답변에는 카드를 띄우지 않고, 느린 답변일 때 덱을 돌려 보여 준다.
const SHOW_AFTER_MS = 3000;
const ROTATE_EVERY_MS = 8000;

async function fetchPantryCard(): Promise<WaitCard | null> {
  try {
    const res = await fetch("/api/pantry?sort=updated_at&order=desc");
    if (!res.ok) return null;
    return pantryCard((await res.json()) as PantryListResponse);
  } catch {
    // The pantry nudge is optional — facts still show without it.
    // 찻장 알림은 선택 사항 — 없어도 상식 카드는 그대로 나온다.
    return null;
  }
}

export function WaitCards({ deck }: { deck?: WaitCard[] }) {
  const [cards, setCards] = useState<WaitCard[]>(() => deck ?? buildDeck());
  const [visible, setVisible] = useState(false);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    let alive = true;
    void fetchPantryCard().then((card) => {
      if (alive && card) setCards((prev) => [card, ...prev]);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const show = setTimeout(() => setVisible(true), SHOW_AFTER_MS);
    return () => clearTimeout(show);
  }, []);

  useEffect(() => {
    if (!visible) return;
    const id = setInterval(() => setIndex((i) => i + 1), ROTATE_EVERY_MS);
    return () => clearInterval(id);
  }, [visible]);

  if (!visible || cards.length === 0) return null;
  const card = cards[index % cards.length];

  return (
    <div className="ml-11 max-w-[75%] rounded-lg border border-card-border bg-surface px-4 py-3">
      <p className="text-micro text-taupe">{WAIT_CARD_HEADINGS[card.kind]}</p>
      <p className="mt-1 text-body-sm text-espresso">{card.text}</p>
    </div>
  );
}
