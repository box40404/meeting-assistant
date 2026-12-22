import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/source-serif-4";
import "./globals.css";
import { THEME_INIT_SCRIPT } from "@/lib/theme";

export const metadata: Metadata = {
  title: "Итоги — резюме встречи и задачи из расшифровки",
  description:
    "Вставьте текст расшифровки встречи и получите краткое резюме, принятые решения и список задач с ответственными и сроками.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Цвет системной панели браузера следует системной теме (выбор пользователя в приложении она не видит).
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f5f1" },
    { media: "(prefers-color-scheme: dark)", color: "#131412" },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // suppressHydrationWarning: скрипт в <head> меняет class и style у <html> до гидратации.
    // Флаг действует только на этот элемент и не скрывает ошибки в дочерних.
    <html lang="ru" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="antialiased">{children}</body>
    </html>
  );
}
