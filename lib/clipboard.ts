/**
 * Копирует текст в буфер обмена. Сначала Clipboard API, затем запасной путь через
 * execCommand: Clipboard API недоступен вне защищённого контекста (например, при
 * открытии демо по http:// с другого устройства). Возвращает false, если не вышло.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Отказ в доступе или сбой — пробуем запасной путь.
  }
  return legacyCopy(text);
}

function legacyCopy(text: string): boolean {
  const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.setAttribute("aria-hidden", "true");
  Object.assign(field.style, { position: "fixed", top: "0", left: "0", opacity: "0", pointerEvents: "none" });
  try {
    document.body.appendChild(field);
    field.select();
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    previouslyFocused?.focus();
  }
}
