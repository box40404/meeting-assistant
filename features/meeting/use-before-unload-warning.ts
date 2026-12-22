"use client";

import { useEffect } from "react";

/**
 * Пока `active`, браузер спросит подтверждение при закрытии вкладки, перезагрузке и уходе на другой сайт.
 * Текст окна задаёт браузер, свой показать нельзя. Окно появляется только после действий пользователя
 * на странице, а часть мобильных браузеров (например, Safari на iOS) его не показывает вовсе.
 *
 * Обработчик держим только пока `active`: с активным beforeunload страница в ряде браузеров не попадает
 * в кэш «назад/вперёд».
 */
export function useBeforeUnloadWarning(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Для старых браузеров (Chrome до 119 и др.) требуется непустое присваивание returnValue.
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [active]);
}
