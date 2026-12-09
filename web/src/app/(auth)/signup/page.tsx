import Image from "next/image";
import { SignupForm } from "@/components/auth/signup-form";

export default function SignupPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-8 bg-cream px-6 py-10">
      <div className="flex flex-col items-center gap-3">
        {/* unoptimized — see top-bar.tsx: no sharp in the standalone image. The
            512px source's cream background matches the page.
            unoptimized — top-bar.tsx 참고: standalone 이미지에 sharp 없음. 512px 원본의
            크림 배경이 페이지 배경과 같다. */}
        <Image src="/icons/mascot-512.png" alt="다정 마스코트" width={120} height={120} unoptimized />
        <h1 className="text-display text-ink">다정 AI</h1>
      </div>
      <SignupForm />
    </div>
  );
}
