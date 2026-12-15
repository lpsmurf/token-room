import type { Brief, BriefFigure } from "../lib/brief";
import { fmt } from "../lib/format";
import { renderNarrative } from "../lib/grounding";
import { viewOf } from "../lib/legacy";

/** Narrative from its template: each {{fig:id}} / {{chg:id}} is rendered by the shared renderNarrative, with its call and time on hover. */
function Narrative({
  template,
  figures,
}: {
  template: string;
  figures: Record<string, BriefFigure>;
}) {
  const parts = template.split(/(\{\{(?:fig|chg):[A-Za-z0-9_]+\}\})/);
  return (
    <p className="narrative">
      {parts.map((part, i) => {
        const id = /^\{\{(?:fig|chg):([A-Za-z0-9_]+)\}\}$/.exec(part)?.[1];
        const f = id !== undefined && Object.hasOwn(figures, id) ? figures[id] : undefined;
        if (!f) return part;
        const shown = renderNarrative(part, figures);
        if (shown === part) return part;
        const src = f.figure.sources.map((r) => `${r.endpoint} @ ${r.asOf}`).join("; ");
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: static split of a string
          <span key={i} className="fig" title={`${f.label}: ${src}`}>
            {shown}
          </span>
        );
      })}
    </p>
  );
}

/** Server-rendered report: sections, every figure with the call behind it, the narrative. */
export function ReportView({ brief }: { brief: Brief }) {
  const token = brief.symbol ?? brief.name ?? brief.mint;
  const view = viewOf(brief);
  const figures = brief.figures ?? {};
  return (
    <article className="report">
      <header>
        <h1>{token} daily brief</h1>
        <p className="muted">
          {new Date(brief.asOf).toUTCString()} · mint <code>{brief.mint}</code>
        </p>
      </header>
      {view.template !== undefined ? (
        <Narrative template={view.template} figures={figures} />
      ) : (
        <>
          <p className="narrative">{view.narrative}</p>
          <p className="muted">Legacy report, figures shown below.</p>
        </>
      )}
      {(brief.sections ?? []).map((s) => (
        <section key={s.id} className={`section ${s.status}`}>
          <h2>{s.title}</h2>
          {s.status === "unavailable" ? (
            <p className="muted">Not available in this run: {s.reason}</p>
          ) : (
            <>
              <table>
                <tbody>
                  {s.figureIds.map((id) => {
                    const f = figures[id];
                    if (!f) return null;
                    return (
                      <tr key={id}>
                        <th scope="row">{f.label}</th>
                        <td>
                          <strong>{fmt(f.figure.value, f.format)}</strong>
                          <details className="source">
                            <summary>source</summary>
                            {f.figure.sources.map((r) => (
                              <div key={r.callId}>
                                <code>{r.endpoint}</code> · {new Date(r.asOf).toUTCString()}
                              </div>
                            ))}
                          </details>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {s.watch && <p className="watch">Watch: {s.watch}</p>}
            </>
          )}
        </section>
      ))}
      <footer className="muted attribution">
        <p>{view.attribution.text}</p>
        <p>
          <a href={view.attribution.links.coingecko}>CoinGecko API</a> ·{" "}
          <a href={view.attribution.links.geckoterminal}>GeckoTerminal</a>
        </p>
      </footer>
    </article>
  );
}
