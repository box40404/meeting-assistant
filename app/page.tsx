import { ThemeToggle } from "@/components/theme-toggle";
import { MeetingWorkspace } from "@/features/meeting/meeting-workspace";

function LogoMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" className="size-7 shrink-0">
      <rect width="32" height="32" rx="8" className="fill-primary" />
      <g className="stroke-primary-foreground" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d="M9 11h14M9 16h8" />
        <path d="m17.5 21.5 2.4 2.4 4.6-5" />
      </g>
    </svg>
  );
}

export default function Home() {
  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:shadow-md focus:ring-2 focus:ring-ring"
      >
        Перейти к содержимому
      </a>

      <header className="border-b border-border">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <a
            href="#"
            className="flex items-center gap-2.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <LogoMark />
            <span className="text-lg font-semibold tracking-tight">Итоги</span>
          </a>
          <ThemeToggle />
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-6xl px-4 pb-12 pt-8 sm:px-6 sm:pt-10">
        <h1 className="mb-5 font-serif text-2xl font-semibold leading-tight tracking-tight text-balance sm:text-3xl">
          Резюме встречи и задачи из расшифровки
        </h1>
        <MeetingWorkspace />
      </main>

      <footer className="border-t border-border">
        <p className="mx-auto w-full max-w-6xl px-4 py-5 text-sm text-muted-foreground sm:px-6">
          Расшифровки не сохраняются. Сверяйте результат с исходным текстом.
        </p>
      </footer>
    </>
  );
}
