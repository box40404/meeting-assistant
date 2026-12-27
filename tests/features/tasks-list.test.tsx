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

  it("нет задач: понятное сообщение, без счётчика и без списка", () => {
    render(<TasksSection tasks={[]} />);
    expect(screen.getByText(NO_TASKS_MESSAGE)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Задачи" })).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });
});
