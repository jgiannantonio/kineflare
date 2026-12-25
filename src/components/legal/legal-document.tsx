import type { ReactNode } from "react";
import type { LegalPage } from "@/content/legal";

/** /terms and /privacy: a plain document. Addresses in the text become links. */
export function LegalDocument({ page }: { page: LegalPage }) {
  return (
    <article className="mx-auto flex w-full max-w-[720px] flex-col gap-8 px-4 pt-12 pb-20">
      <header className="flex flex-col gap-3">
        <h1 className="text-[32px] leading-10 font-semibold tracking-[-0.03em] text-text-primary">{page.title}</h1>
        <p className="text-base leading-6 text-text-primary">{linked(page.lead)}</p>
      </header>
      {page.sections.map((s) => (
        <section key={s.id} id={s.id} aria-labelledby={`${s.id}-title`} className="flex scroll-mt-16 flex-col gap-3">
          <h2 id={`${s.id}-title`} className="text-lg leading-7 font-semibold text-text-primary">
            {s.title}
          </h2>
          {s.body.map((part, i) =>
            typeof part === "string" ? (
              <p key={i} className="text-base leading-6 text-text-secondary">
                {linked(part)}
              </p>
            ) : (
              <ul key={i} className="flex list-disc flex-col gap-2 pl-5 text-base leading-6 text-text-secondary">
                {part.map((item) => (
                  <li key={item}>{linked(item)}</li>
                ))}
              </ul>
            ),
          )}
        </section>
      ))}
    </article>
  );
}

function linked(text: string): ReactNode[] {
  return text.split(/([^\s@<>():]+@[^\s@<>()]+\.[a-z]{2,})/i).map((bit, i) =>
    i % 2 ? (
      <a key={i} href={`mailto:${bit}`} className="break-words text-text-primary underline underline-offset-2">
        {bit}
      </a>
    ) : (
      bit
    ),
  );
}
