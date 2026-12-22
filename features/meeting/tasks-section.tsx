import { CalendarClock, User } from "lucide-react";
import type { MeetingTask } from "@/types/meeting";

export const NO_TASKS_MESSAGE = "На встрече не зафиксировано конкретных задач";

/** Известны только ответственный и срок, названные участниками: неизвестное не показываем и не придумываем. */
function TaskItem({ task, index }: { task: MeetingTask; index: number }) {
  const hasMeta = Boolean(task.assignee || task.deadline);

  return (
    <li className="flex gap-3 py-3 first:pt-1 last:pb-1">
      <span
        aria-hidden="true"
        className="w-6 shrink-0 pt-px text-right text-sm tabular-nums leading-6 text-muted-foreground"
      >
        {index + 1}
      </span>
      <div className="min-w-0 flex-1">
        <p className="break-words text-[15px] leading-6">{task.description}</p>
        {hasMeta && (
          <dl className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm leading-5">
            {task.assignee && (
              <div className="flex min-w-0 items-start gap-1.5">
                <dt className="sr-only">Ответственный</dt>
                <User aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-primary" />
                <dd className="min-w-0 break-words font-medium">{task.assignee}</dd>
              </div>
            )}
            {task.deadline && (
              <div className="flex min-w-0 items-start gap-1.5">
                <dt className="sr-only">Срок</dt>
                <CalendarClock aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-primary" />
                <dd className="min-w-0 break-words text-muted-foreground">{task.deadline}</dd>
              </div>
            )}
          </dl>
        )}
      </div>
    </li>
  );
}

export function TasksSection({ tasks }: { tasks: MeetingTask[] }) {
  return (
    <section aria-labelledby="tasks-heading" className="flex min-w-0 flex-col gap-3">
      <div className="flex min-h-8 items-center">
        <h2 id="tasks-heading" className="font-serif text-xl font-semibold tracking-tight">
          {tasks.length > 0 ? `Задачи · ${tasks.length}` : "Задачи"}
        </h2>
      </div>

      {tasks.length === 0 ? (
        <p className="rounded-lg border border-border bg-surface-muted px-3.5 py-3 text-[15px] leading-6">
          {NO_TASKS_MESSAGE}
        </p>
      ) : (
        // Список прокручивается сам и не растягивает страницу. Он focusable (tabIndex=0),
        // чтобы его можно было прокручивать с клавиатуры. Порядок — как в ответе модели.
        // `relative` обязателен: у скрытых подписей (sr-only) position:absolute, и без него они
        // «вытекают» из области прокрутки и растягивают всю страницу пустым пространством.
        <ol
          role="list"
          tabIndex={0}
          aria-labelledby="tasks-heading"
          className="scroll-thin relative -mr-2 max-h-[min(26rem,60vh)] divide-y divide-border overflow-y-auto overscroll-contain rounded-sm pr-2 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface lg:max-h-[min(32rem,60vh)]"
        >
          {tasks.map((task, index) => (
            <TaskItem key={index} task={task} index={index} />
          ))}
        </ol>
      )}
    </section>
  );
}
