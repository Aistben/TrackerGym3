import { useMemo, useState } from "react";
import { KNOWLEDGE_ARTICLES, KNOWLEDGE_DISCLAIMER, KNOWLEDGE_SOURCES, knowledgeMealExample } from "../lib/knowledge";
import { normalizeText } from "../lib/search";
import { round } from "../lib/nutrition";

const example = knowledgeMealExample();
function SourceRefs({ ids }: { ids: number[] }) {
  return <span className="knowledge-refs">{ids.map((id) => <a key={id} href={`#knowledge-source-${id}`} aria-label={`Источник ${id}`}>[{id}]</a>)}</span>;
}
export default function KnowledgeView() {
  const [query, setQuery] = useState("");
  const articles = useMemo(() => {
    const tokens = normalizeText(query).split(" ").filter(Boolean);
    return KNOWLEDGE_ARTICLES.filter((article) => {
      const text = normalizeText([article.title, article.subtitle, article.keywords, article.takeaway,
        ...article.sections.flatMap((s) => [s.title, ...s.paragraphs, ...(s.bullets ?? [])])].join(" "));
      return tokens.every((token) => text.includes(token));
    });
  }, [query]);

  return <div className="knowledge-view space-y-4 pb-28">
    <header className="page-heading"><div><p className="eyebrow">Силовые · питание · наука</p><h1>База знаний</h1></div><span className="quiet-badge">3 источника</span></header>
    <section className="card knowledge-intro p-4 space-y-3" aria-labelledby="knowledge-intro-title">
      <span className="quiet-badge">Для силовика и пауэрлифтера</span>
      <h2 id="knowledge-intro-title" className="text-xl font-semibold leading-snug">Больше мышц.<br /><span className="text-mute">Без гонки за весом.</span></h2>
      <p className="text-sm leading-relaxed text-mute">Три англоязычные научные публикации — понятными словами на русском. Питание, постепенный набор и контроль лишнего жира, с оговорками и примерами.</p>
      <div className="knowledge-reading-note">Самостоятельные русскоязычные конспекты и редакционные примеры, не полные переводы книг. Публикации 2017, 2019 и 2023 годов — не исчерпывающий обзор всей современной литературы.</div>
    </section>

    <details className="card knowledge-details">
      <summary>С чего начать <span className="text-[11px] font-normal text-mute">Краткий маршрут</span></summary>
      <div className="knowledge-details-body space-y-3 text-sm leading-relaxed">
        <ol className="list-decimal space-y-2 pl-5 text-mute">
          <li><b className="text-ink">Уточни поддержание.</b> Формула — только оценка; сопоставь питание и тенденцию веса. Для опытного атлета обзор предлагает более сдержанный профицит, чем для новичка. <SourceRefs ids={[1]} /></li>
          <li><b className="text-ink">Собери рацион.</b> Белок 1,6–2,2 г/кг — ориентир обзора набора, а не обязательный максимум. Углеводы и жиры тоже должны помещаться в калории. <SourceRefs ids={[1, 2]} /></li>
          <li><b className="text-ink">Следи за ответом.</b> Быстрее набирать вес не обязательно означает быстрее растить мышцы. Смотри также на тренировочные результаты и изменения телосложения. <SourceRefs ids={[3]} /></li>
        </ol>
        <p className="knowledge-reading-note">Дальше: прочитай три конспекта → посмотри пример питания → сопоставь идеи со своим дневником. Приложение не назначает диету и не меняет норму автоматически.</p>
      </div>
    </details>

    <label className="block"><span className="mb-2 block text-xs text-mute">Найти в конспектах</span><input type="search" className="field compact" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Белок, рис, профицит, жим…" /></label>
    <p className="text-[11px] text-mute" role="status">Конспектов: {articles.length} из {KNOWLEDGE_ARTICLES.length}</p>
    {!articles.length && <p className="card p-4 text-sm text-mute">Не найдено. Попробуй «белок», «углеводы» или «профицит».</p>}
    {articles.map((article) => {
      const source = KNOWLEDGE_SOURCES.find((s) => s.id === article.sourceId)!;
      return <details key={article.id} className="card knowledge-article" id={`knowledge-${article.id}`}>
        <summary>
          <span className="knowledge-article-number" aria-hidden="true">0{source.id}</span>
          <span className="min-w-0"><span className="block text-sm font-semibold leading-snug">{article.title}</span><span className="mt-1 block text-[11px] font-normal leading-relaxed text-mute">{source.year} · около {article.minutes} мин · {source.kind}</span></span>
          <span className="knowledge-chevron" aria-hidden="true">⌄</span>
        </summary>
        <div className="knowledge-article-body">
          <p className="text-sm text-mute leading-relaxed">{article.subtitle}</p>
          <div className="knowledge-takeaway"><p className="eyebrow mb-2">Главная мысль</p><p>{article.takeaway}</p><SourceRefs ids={[source.id]} /></div>
          {article.sections.map((section) => <section key={section.title} className="knowledge-section">
            <h3>{section.title}</h3>
            {section.paragraphs.map((p) => <p key={p}>{p}</p>)}
            {section.bullets && <ul>{section.bullets.map((b) => <li key={b}>{b}</li>)}</ul>}
          </section>)}
          <aside className="knowledge-limits"><h3 className="mb-2 text-xs font-semibold text-ink">Границы выводов</h3><p>{article.limitations}</p></aside>
          <p className="mt-4 text-xs leading-relaxed text-mute">Основа конспекта: <SourceRefs ids={[source.id]} />{article.id === "protein" && <> Сопоставление диапазонов: <SourceRefs ids={[1]} /></>}{article.id === "surplus-study" && <> Редакционный алгоритм также опирается на <SourceRefs ids={[1, 2]} /></>}</p>
          <a className="knowledge-original" href={source.url} target="_blank" rel="noopener noreferrer">Читать оригинал на английском ↗</a>
        </div>
      </details>;
    })}

    <details className="card knowledge-details" id="knowledge-meal-example">
      <summary>Пример дня питания <span className="knowledge-chevron" aria-hidden="true">⌄</span></summary>
      <div className="knowledge-details-body space-y-4">
        <p className="text-sm leading-relaxed text-mute">Учебный конструктор, а не персональная норма и не меню авторов исследований. Идея — распределить белок и сочетать его с гарниром, овощами и фруктами. <SourceRefs ids={[1, 2]} /></p>
        <div className="knowledge-takeaway"><p className="text-sm font-semibold">Примерно {round(example.totals.kcal)} ккал за день</p><div className="mt-2 flex flex-wrap gap-3 text-xs"><span className="text-acc2">Б {round(example.totals.protein)} г</span><span className="text-warn">Ж {round(example.totals.fat)} г</span><span className="text-acc">У {round(example.totals.carbs)} г</span></div></div>
        <p className="text-xs leading-relaxed text-mute">Итоги вычислены по встроенным карточкам, округлены и ориентировочны. Крупы и макароны — сухая масса, курица — сырая, овощи и рыба — масса съедобной части до приготовления. Масло указано отдельно; неучтённые соусы и добавки изменят итог.</p>
        {example.meals.map((meal) => <section key={meal.title} className="knowledge-example-meal">
          <h3 className="text-sm font-semibold">{meal.title} <span className="ml-1 text-[11px] font-normal text-mute">≈ {round(meal.totals.kcal)} ккал</span></h3>
          <ul className="mt-2 space-y-1 text-xs leading-relaxed text-mute">{meal.entries.map((entry) => <li key={entry.id}>{entry.name} — {entry.grams} г</li>)}</ul>
        </section>)}
        <p className="knowledge-reading-note">Порции нужно адаптировать под свою потребность, аппетит, предпочтения и ограничения. Можно менять продукты на подходящие аналоги, пересчитывая дневной итог. Пример ничего не добавляет в дневник и не меняет настройки.</p>
      </div>
    </details>

    <section className="card p-4 space-y-4" aria-labelledby="knowledge-sources-title">
      <h2 id="knowledge-sources-title" className="text-sm font-semibold">Источники · полный текст бесплатно</h2>
      {KNOWLEDGE_SOURCES.map((source) => <div key={source.id} id={`knowledge-source-${source.id}`} className="knowledge-source">
        <h3 className="text-xs font-semibold">[{source.id}] {source.authors} · {source.year}</h3>
        <p className="mt-1 text-xs leading-relaxed text-mute" lang="en">{source.title}</p>
        <p className="mt-1 text-[11px] leading-relaxed text-mute">{source.journal}. DOI: {source.doi}</p>
        <a className="knowledge-original" href={source.url} target="_blank" rel="noopener noreferrer">Открыть оригинал [EN] ↗</a>
      </div>)}
      <p className="text-[11px] leading-relaxed text-mute">Конспекты включены в сборку приложения и не требуют отдельного запроса к серверу. Для открытия оригиналов нужен интернет. Наличие этих текстов не гарантирует офлайн-запуск самого приложения.</p>
    </section>
    <aside className="knowledge-disclaimer" aria-label="Об ограничениях материалов">{KNOWLEDGE_DISCLAIMER}</aside>
  </div>;
}
