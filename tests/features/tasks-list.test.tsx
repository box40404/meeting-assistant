import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { NO_TASKS_MESSAGE, TasksSection } from "@/features/meeting/tasks-section";
import type { MeetingTask } from "@/types/meeting";

const many = (n: number): MeetingTask[] =>
  Array.from({ length: n }, (_, i) => ({
    description: `Задача №${i + 1}`,
    assignee: i % 3 === 0 ? null : `Исполнитель ${i + 1}`,
    deadline: i % 4 === 0 ? null : `до ${i + 1} числа`,
  }));

describe("TasksSection: большой список", () => {
  it("показывает количество в заголовке: «Задачи · 18»", () => {
    render(<TasksSection tasks={many(18)} />);
    expect(screen.getByRole("heading", { name: "Задачи · 18" })).toBeInTheDocument();
  });

  it("не скрывает задачи: все 18 есть в DOM и идут в исходном порядке", () => {
    render(<TasksSection tasks={many(18)} />);
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(18);
    expect(items.map((li) => within(li).getByText(/^Задача №\d+$/).textContent)).toEqual(
      Array.from({ length: 18 }, (_, i) => `Задача №${i + 1}`),
    );
  });

  it("список прокручивается сам, доступен с клавиатуры и имеет имя", () => {
    render(<TasksSection tasks={many(18)} />);
    const list = screen.getByRole("list", { name: "Задачи · 18" });
    expect(list).toHaveAttribute("tabindex", "0");
    expect(list.className).toMatch(/overflow-y-auto/);
    expect(list.className).toMatch(/max-h-/); // высота ограничена — страницу не растягивает
    expect(list.className).toMatch(/overscroll-contain/);
    // Containing block для скрытых (absolute) подписей: иначе они растягивают страницу за пределы списка.
    expect(list.className).toMatch(/(^|\s)relative(\s|$)/);
  });

  it("длинные имена и сроки переносятся и показываются целиком", () => {
    const longName = "Константин-Александр Рождественский-Мещерский и команда внешней интеграции";
    const longDeadline = "после того как юристы согласуют финальную редакцию договора, но не позднее конца квартала";
    render(<TasksSection tasks={[{ description: "Проверить договор", assignee: longName, deadline: longDeadline }]} />);

    const name = screen.getByText(longName);
    const deadline = screen.getByText(longDeadline);
    expect(name.className).toMatch(/break-words/);
    expect(deadline.className).toMatch(/break-words/);
    expect(name.className).toMatch(/min-w-0/);
  });

  it("одна задача: заголовок с количеством и список без искажений", () => {
    render(<TasksSection tasks={many(1)} />);
    expect(screen.getByRole("heading", { name: "Задачи · 1" })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });

  it("нет задач: понятное сообщение, без счётчика и без списка", () => {
    render(<TasksSection tasks={[]} />);
    expect(screen.getByText(NO_TASKS_MESSAGE)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Задачи" })).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });
});
