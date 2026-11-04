// Demo chat: recognises common instructions by keywords (PL/EN) and uses the same
// tools as the real agent, so the whole flow works without an API key.
import type { Run } from "../agent/schemas";
import { tools, type ToolContext } from "./tools";

const has = (text: string, re: RegExp) => re.test(text.toLowerCase());

export async function demoReply(run: Run, ctx: ToolContext): Promise<string> {
  const text = (run.chat ?? []).at(-1)?.text ?? "";
  const pl = run.locale === "pl";
  const say = (a: string, b: string) => (pl ? a : b);

  if (has(text, /wstrzymaj|zatrzymaj wszystko|pause|stop sending/)) return tools.pause(ctx);
  if (has(text, /wzn[oó]w|resume/)) return tools.resume(ctx);
  const known = /(?:pracowali[sś]my|wsp[oó]łpracowali[sś]my|znamy|worked with)\s+(?:z|ze|with)?\s*(.+?)[?.!]*$/i.exec(text);
  if (known) return tools.find_creator(ctx, { name: known[1].trim() });
  const budget = /(\d[\d\s.,]*)\s*(k\b|tys|ty[sś]\.?|thousand)?/i.exec(text);
  if (budget && has(text, /prognoz|forecast|ile (zasi[eę]gu|wy[sś]wietle)|co (dostaniemy|kupimy|kupi)|bud[zż]et|budget|what do we get/)) {
    const n = Number(budget[1].replace(/[\s.]/g, "").replace(",", "."));
    if (n > 0) return tools.forecast(ctx, { budget: budget[2] ? n * 1000 : n });
  }
  if (has(text, /raport|pdf|report/)) return tools.client_report(ctx);
  if (has(text, /uwagi klienta|uwzgl[eę]dnij.*klient|feedback klienta|opini[ae] klienta|client'?s? (feedback|comments)|apply.*client/)) {
    return tools.apply_client_feedback(ctx);
  }
  if (has(text, /link.*(klient|akceptac)|udost[eę]pnij.*klient|share|(client|approval) link|link for the client/)) {
    return tools.share_link(ctx, { showPrices: has(text, /cen|stawk|price|rate/) && !has(text, /bez cen|without price|no price/) });
  }
  if (has(text, /przeka[zż]|negocjator|napisz do (nich|tw[oó]rc)|hand over|reach out/)) {
    return tools.hand_over(ctx, { creators: "liked" });
  }
  if (has(text, /(aktualizac|podsumowani|update|mail|wiadomo[sś][cć]).*(klient|client)|(klient|client).*(aktualizac|update)/)) {
    return tools.client_update(ctx);
  }
  if (has(text, /status|co s[lł]ycha[cć]|co si[eę] dzieje|gdzie jeste|what'?s up|progress|podsumuj/)) {
    await tools.get_status(ctx);
    const active = run.campaigns.filter((c) => !c.archived);
    const deals = run.outreach?.deals ?? [];
    return say(
      `Runda ${run.round}: ${active.length} kampanie, ${run.creators.filter((c) => !c.archived).length} twórców w planie${deals.length ? `, ${deals.length} rozmów (dogadane: ${deals.filter((d) => d.status === "agreed").length})` : ""}. ${ctx.cards.length ? "Poniżej to, co czeka na Twoje kliknięcie." : "Nic nie czeka na Twoją decyzję."}`,
      `Round ${run.round}: ${active.length} campaigns, ${run.creators.filter((c) => !c.archived).length} creators in the plan${deals.length ? `, ${deals.length} conversations (agreed: ${deals.filter((d) => d.status === "agreed").length})` : ""}. ${ctx.cards.length ? "Below is what waits for your click." : "Nothing is waiting for you."}`,
    );
  }
  const moreCreators = /(wi[eę]cej|dobierz|znajd[zź]|dodaj|more|find|add)\D*(\d+)?.*(tw[oó]rc|influenc|creator)/i.exec(text);
  if (moreCreators) {
    const named = run.campaigns.filter((c) => !c.archived).find((c) => text.toLowerCase().includes(c.name.toLowerCase()));
    if (named) return tools.add_creators(ctx, { campaign: named.id, count: Number(moreCreators[2] ?? 5), criteria: text });
    // Several campaigns and none named: ask which one, with answers to click.
    const active = run.campaigns.filter((c) => !c.archived);
    if (active.length > 1 && !run.outreach && !has(text, /wszystk|every|all/)) {
      await tools.ask_choice(ctx, { question: say("Do której kampanii dobrać twórców?", "Which campaign should I find creators for?"), options: [...active.slice(0, 4).map((c) => `${say("Więcej twórców do", "More creators for")} ${c.name}`), say("Więcej twórców do wszystkich kampanii", "More creators for all campaigns")] });
      return say("Do której kampanii? Kliknij odpowiedź poniżej.", "Which campaign? Click an answer below.");
    }
    await tools.refine_plan(ctx, { instruction: text, scope: "creators" });
    return say("Dobieram nowych twórców do wszystkich kampanii. Polubieni zostają.", "Finding new creators for every campaign. Liked ones stay.");
  }
  if (has(text, /odwa[zż]n|kreatywn|inne kampanie|nowe kampanie|zmie[nń] kampani|bold|creative|different campaign|new campaign/)) {
    await tools.refine_plan(ctx, { instruction: text, scope: "campaigns" });
    return say("Przygotowuję nowe koncepcje w tym kierunku. Polubione kampanie zostają.", "Preparing new concepts in that direction. Liked campaigns stay.");
  }
  if (has(text, /celujemy|grupa docelowa|marka (to|jest)|target|audience|our brand/)) {
    await tools.refine_plan(ctx, { instruction: text, scope: "brand" });
    return say("Poprawiam profil marki i przebudowuję plan.", "Updating the brand profile and rebuilding the plan.");
  }
  return say(
    "W trybie demo rozumiem m.in.: „status”, „bardziej odważne kampanie”, „dobierz więcej twórców”, „przekaż polubionych”, „wstrzymaj”, „aktualizacja dla klienta”, „link dla klienta”, „uwzględnij uwagi klienta”, „raport PDF”. Z kluczem API zrozumiem dowolne polecenie.",
    "In demo mode I understand e.g.: \"status\", \"bolder campaigns\", \"find more creators\", \"hand over the liked ones\", \"pause\", \"update for the client\", \"link for the client\", \"apply the client feedback\", \"PDF report\". With an API key I understand any instruction.",
  );
}
