import { avatarUidUrl, avatarUrl, coverUrl } from "./formatters";
import { formatChartModeLabel } from "./chartMode";
import { URLS } from "../lib/urls";
import type { RespWikiTemplate } from "../network/api";
import {
  sanitizeUrl,
  sanitizeRenderedHtml,
  type WikiTemplate,
} from "./wiki";

type TranslateFn = (
  key: string,
  vars?: Record<string, string | number>
) => string;

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");

type Loose = Record<string, unknown>;
const asObj = (v: unknown): Loose =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Loose) : {};
const asArr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const s = (v: unknown, fb = ""): string =>
  v === undefined || v === null || v === "" ? fb : String(v);
const n2 = (v: unknown): number => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const field = (d: Loose, p: Record<string, string>, key: string): string => {
  const dv = d[key];
  return dv === undefined || dv === null || dv === "" ? p[key] ?? "" : String(dv);
};

const tOr = (
  t: TranslateFn,
  key: string,
  fallback: string,
  vars?: Record<string, string | number>
): string => {
  const res = t(key, vars);
  if (res && res !== key) return res;
  if (!vars) return fallback;
  return Object.entries(vars).reduce(
    (acc, [k, v]) => acc.replace(new RegExp(`\\{\\{${k}\\}\\}`, "g"), String(v)),
    fallback
  );
};

const chartLink = (id: string) => sanitizeUrl(URLS.chartPage(id));
const userLink = (uid: string) => sanitizeUrl(URLS.user(uid));

const safeCoverSrc = (cover?: string): string => {
  if (cover && cover.trim()) {
    const resolved = coverUrl(cover);
    if (!resolved.startsWith("data:")) {
      return sanitizeUrl(resolved);
    }
  }
  return "/static/img/cover.png";
};

const avatarImg = (uid: string, username: string, avatar?: string): string => {
  if (!uid) return "";
  const rawSrc = avatar && avatar.length ? avatarUrl(avatar, uid) : avatarUidUrl(n2(uid));
  const src = rawSrc.startsWith("data:") ? "/static/img/avatar.png" : rawSrc;
  const uidAttr = /^[0-9]+$/.test(uid) ? ` data-fallback-uid="${escapeHtml(uid)}"` : "";
  return `<img src="${sanitizeUrl(src)}" alt="${escapeHtml(username)}"${uidAttr}/>`;
};

const formatScore = (raw: string, num: number): string => {
  if (/^-?\d+$/.test(raw.trim()) && Number.isSafeInteger(num)) {
    return num.toLocaleString();
  }
  return raw;
};

const buildTemplateHtml = (
  t: TranslateFn,
  tmpl: WikiTemplate,
  resp: RespWikiTemplate
): string => {
  const n = tmpl.name.replace(/^_/, "");
  const p = tmpl.params;
  const obj: Loose = asObj(resp.data);
  const arr: unknown[] = Array.isArray(resp.data) ? resp.data : [];
  const g = (key: string) => field(obj, p, key);

  const chart = () => {
    const pickId = (...vals: (string | undefined)[]) =>
      vals.find((v) => v !== undefined && v !== "" && n2(v) > 0) ?? "";
    const id =
      pickId(g("id"), g("cid"), g("chart_id")) ||
      pickId(p.id, p.cid, p.chart_id);
    const rawMode = n2(obj.mode ?? p.mode);
    const mode = Number.isInteger(rawMode) && rawMode >= 0 && rawMode <= 9 ? rawMode : 0;
    return {
      id,
      title: g("title"),
      version: g("version"),
      cover: g("cover"),
      mode,
      finish: Boolean(obj.finish) || p.finish === "1" || p.finish === "true",
      condition: g("condition"),
      description: g("description"),
    };
  };

  if (n === "action") {
    return `<a href="${sanitizeUrl(g("link") || "#")}" class="g_round g_action">${escapeHtml(
      g("title")
    )}</a>`;
  }

  if (n === "achieve") {
    const uid = n2(obj.uid);
    if (uid <= 1) {
      return `<div class="g_tmpl_login">${escapeHtml(
        tOr(t, "wiki.template.login", "Please sign in to view this block.")
      )}</div>`;
    }
    return `<a href="/accounts/user/achieve/${uid}" class="g_round g_action">${escapeHtml(
      g("title")
    )}</a>`;
  }

  if (n === "activity") {
    const c = chart();
    const conds = c.condition.split("|").map((x) => x.trim()).filter(Boolean);
    const condHtml = conds.length
      ? conds.map((x) => `<p class="cond">${escapeHtml(x)}</p>`).join("")
      : `<p class="cond">N/A</p>`;
    const desc = c.description
      ? `<p class="desc">${escapeHtml(c.description)}</p>`
      : "";
    const versionHtml = c.version
      ? `<p class="sub textfix">${escapeHtml(c.version)}</p>`
      : "";
    const goalLabel = tOr(t, "wiki.template.goal", "Goal");
    return `<div class="g_tmpl_activity"><a href="${chartLink(
      c.id
    )}"><div class="g_cover"><img class="g_cover_img" src="${safeCoverSrc(
      c.cover
    )}" alt="${escapeHtml(c.title)}"/></div><div class="right"><p class="g_tmpl_title textfix">${escapeHtml(
      c.title || (c.id ? `Chart #${c.id}` : "")
    )}</p>${versionHtml}<p class="goal">${escapeHtml(goalLabel)}</p>${condHtml}${desc}</div></a></div>`;
  }

  if (n === "chart") {
    const c = chart();
    const versionHtml = c.version
      ? `<p class="sub textfix">${escapeHtml(c.version)}</p>`
      : "";
    const hint = c.id
      ? `<p class="g_tmpl_event_meta"><span class="g_tmpl_cid">c${escapeHtml(
          c.id
        )}</span><span class="g_tmpl_hint">${escapeHtml(
          tOr(t, "wiki.template.searchDownload", "Search in game")
        )}</span></p>`
      : "";
    return `<div class="g_tmpl_activity is-chart"><a href="${chartLink(
      c.id
    )}"><div class="g_cover"><img class="g_cover_img" src="${safeCoverSrc(
      c.cover
    )}" alt="${escapeHtml(c.title)}"/></div><div class="right"><p class="g_tmpl_title textfix">${escapeHtml(
      c.title || (c.id ? `Chart #${c.id}` : "")
    )}</p>${versionHtml}${hint}</div></a></div>`;
  }

  if (n === "event" || n === "event_chart") {
    const c = chart();
    const finLabel = tOr(t, "wiki.template.finish", "Finished");
    const fin = c.finish ? `<span class="fin">${escapeHtml(finLabel)}</span>` : "";
    const versionHtml = c.version
      ? `<p class="g_tmpl_event_sub textfix">${escapeHtml(c.version)}</p>`
      : "";
    const metaHtml = c.id
      ? `<p class="g_tmpl_event_meta"><span class="g_tmpl_cid">c${escapeHtml(c.id)}</span>${
          n === "event"
            ? `<span class="g_tmpl_hint">${escapeHtml(
                tOr(t, "wiki.template.searchDownload", "Search in game")
              )}</span>`
            : ""
        }</p>`
      : "";
    return `<div class="g_tmpl_event${c.finish ? " is-finished" : ""}"><a class="g_tmpl_event_cover" href="${chartLink(
      c.id
    )}"><img class="g_cover_img" src="${safeCoverSrc(c.cover)}" alt="${escapeHtml(
      c.title
    )}"/></a><div class="right"><div class="g_tmpl_event_head"><p class="title"><img class="g_tmpl_mode" src="/static/img/mode/mode-${
      c.mode
    }.png" alt="${escapeHtml(formatChartModeLabel({ mode: c.mode, version: c.version }))}"/><a class="g_tmpl_event_link textfix" href="${chartLink(
      c.id
    )}">${escapeHtml(
      c.title || (c.id ? `Chart #${c.id}` : "")
    )}</a></p>${fin}</div>${versionHtml}${metaHtml}</div></div>`;
  }

  if (n === "event3") {
    const total = n2(obj.total ?? p.total);
    const items = asArr(obj.items ?? obj.list ?? p.items);
    const chartLabel = tOr(t, "wiki.template.chart", "Chart");
    const pointLabel = tOr(t, "wiki.template.point", "Points");
    const currentLabel = tOr(
      t,
      "wiki.template.currentPoints",
      "Current: {{total}} pt",
      { total: total.toLocaleString() }
    );
    const lis = items
      .map((it) => {
        const o = asObj(it);
        const cid = s(o.cid ?? o.chart_id ?? o.id);
        const title = s(o.title ?? o.name);
        const pointRaw = s(o.point ?? o.score ?? 0);
        const point = formatScore(pointRaw, n2(pointRaw));
        return `<li><span class="col-main textfix"><a href="${chartLink(
          cid
        )}">${escapeHtml(title)}</a></span><span class="col-val">${escapeHtml(
          point
        )}</span></li>`;
      })
      .join("");
    const listHtml =
      items.length > 0
        ? `<div class="list_head"><span class="col-main">${escapeHtml(
            chartLabel
          )}</span><span class="col-val">${escapeHtml(
            pointLabel
          )}</span></div><ul class="list">${lis}</ul>`
        : "";
    return `<div class="g_normallist"><div class="g_normallist_summary">${escapeHtml(
      currentLabel
    )}</div>${listHtml}</div>`;
  }

  if (n === "eventsum") {
    const items = arr.length ? arr : asArr(obj.list ?? obj.items);
    const rankLabel = tOr(t, "wiki.template.table.rank", "#");
    const playerLabel = tOr(t, "wiki.template.table.player", "Player");
    const scoreLabel = tOr(t, "wiki.template.score", "Score");
    if (!items.length) {
      return `<span class="clear"></span><div class="score_area"><div class="g_tmpl_empty">${escapeHtml(
        tOr(t, "wiki.template.empty", "No entries yet.")
      )}</div></div>`;
    }
    const parsed = items.map((it) => {
      const o = asObj(it);
      const totalRaw = s(o.total ?? o.score ?? 0);
      return {
        uid: s(o.uid ?? o.user ?? o.id),
        username: s(o.username ?? o.name),
        avatar: s(o.avatar),
        totalRaw,
        totalNum: n2(totalRaw),
      };
    });
    const maxScore = parsed.reduce((m, x) => (x.totalNum > m ? x.totalNum : m), 0);
    const lis = parsed
      .map((item, i) => {
        const rank = i + 1;
        const pct = maxScore > 0 ? Math.max(2, Math.round((item.totalNum / maxScore) * 100)) : 0;
        const scoreText = formatScore(item.totalRaw, item.totalNum);
        const isTop = rank <= 3;
        const rankCell = isTop
          ? `<span class="rank"><i class="label top-${rank}">${rank}</i></span>`
          : `<span class="rank">${rank}</span>`;
        const avatarHtml = isTop
          ? `<span class="avatar">${avatarImg(item.uid, item.username, item.avatar)}</span>`
          : "";
        return `<li${isTop ? ` class="top is-rank-${rank}"` : ""}>${rankCell}<span class="name textfix">${avatarHtml}<a href="${userLink(
          item.uid
        )}">${escapeHtml(
          item.username
        )}</a></span><span class="bar" aria-hidden="true"><i style="width:${pct}%"></i></span><span class="score">${escapeHtml(
          scoreText
        )}</span></li>`;
      })
      .join("");
    return `<span class="clear"></span><div class="score_area"><div class="list_head"><span class="rank">${escapeHtml(
      rankLabel
    )}</span><span class="name">${escapeHtml(
      playerLabel
    )}</span><span class="bar" aria-hidden="true"></span><span class="score">${escapeHtml(
      scoreLabel
    )}</span></div><ul class="list">${lis}</ul></div>`;
  }

  if (n === "first") {
    const pic = g("pic");
    const logoSrc = pic ? sanitizeUrl(`/static/img/${pic}`) : "";
    const time = g("time");
    const ru = obj.user ?? p.user ?? obj.uid ?? p.uid ?? obj.id ?? p.id;
    let uid = "";
    let username = "";
    let avatar = "";
    if (ru && typeof ru === "object") {
      const u = asObj(ru);
      uid = s(u.uid ?? u.id);
      username = s(u.username ?? u.name ?? obj.username ?? p.username);
      avatar = s(u.avatar);
    } else if (ru) {
      uid = s(ru);
      username = s(obj.username ?? p.username);
    }
    const logoHtml = logoSrc ? `<img class="logo" src="${logoSrc}" alt=""/>` : "";
    const body =
      uid || username
        ? `<span class="avatar">${avatarImg(
            uid,
            username,
            avatar
          )}</span><div class="right"><a class="textfix" href="${userLink(
            uid
          )}">${escapeHtml(username)}</a>${
            time ? `<p class="g_tmpl_time">${escapeHtml(time)}</p>` : ""
          }</div>`
        : `<div class="empty">${escapeHtml(
            tOr(t, "wiki.template.empty", "No entries yet.")
          )}</div>`;
    return `<div class="g_tmpl_first g_rblock">${body}${logoHtml}</div>`;
  }

  if (n === "grouplist") {
    const users = asArr(obj.users ?? obj.list ?? p.users);
    if (!users.length) {
      return `<div class="g_tmpl_login">${escapeHtml(
        tOr(t, "wiki.template.empty", "No entries yet.")
      )}</div>`;
    }
    const cards = users
      .map((it) => {
        const u = asObj(it);
        const uid = s(u.uid ?? u.id);
        const username = s(u.username ?? u.name);
        return `<div class="g_tmpl_user"><span class="avatar">${avatarImg(
          uid,
          username,
          s(u.avatar)
        )}</span><a class="textfix" href="${userLink(uid)}">${escapeHtml(
          username
        )}</a></div>`;
      })
      .join("");
    return `<div class="g_tmpl_grouplist">${cards}</div>`;
  }

  if (n === "level") {
    const levels = asArr(obj.levels ?? obj.list ?? p.levels);
    const levelLabel = tOr(t, "wiki.template.level", "Level");
    const chartsLabel = tOr(t, "wiki.template.charts", "Charts");
    const lis = levels
      .map((it) => {
        let a = "";
        let b = "";
        if (Array.isArray(it)) {
          a = s(it[0]);
          b = s(it[1]);
        } else {
          const o = asObj(it);
          a = s(o.level ?? o[0] ?? o.name);
          b = s(o.count ?? o.charts ?? o[1]);
        }
        return `<li><span class="col-main">${escapeHtml(
          a
        )}</span><span class="col-val">${escapeHtml(b)}</span></li>`;
      })
      .join("");
    return `<div class="g_normallist"><div class="list_head"><span class="col-main">${escapeHtml(
      levelLabel
    )}</span><span class="col-val">${escapeHtml(
      chartsLabel
    )}</span></div><ul class="list">${lis}</ul></div>`;
  }

  if (n === "login") {
    return `<div class="g_tmpl_login">${escapeHtml(
      tOr(t, "wiki.template.login", "Please sign in to view this block.")
    )}</div>`;
  }

  if (n === "user") {
    const uid = g("uid") || g("touid") || g("id");
    const username = g("username") || g("name");
    const hasUid = n2(uid) > 0;
    if (!hasUid && !username) {
      return `<div class="g_tmpl_user is-empty"><span class="g_tmpl_user_empty">TBD</span></div>`;
    }
    const label = username || `#${uid}`;
    if (!hasUid) {
      return `<div class="g_tmpl_user"><span class="g_tmpl_user_empty">${escapeHtml(
        label
      )}</span></div>`;
    }
    return `<div class="g_tmpl_user"><span class="avatar">${avatarImg(
      uid,
      label,
      s(obj.avatar)
    )}</span><a class="textfix" href="${userLink(uid)}">${escapeHtml(
      label
    )}</a></div>`;
  }

  if (n === "vote") {
    const eid = g("eid");
    const choice = g("choice") || "1";
    const voted = obj.voted === true || p.voted === "1" || p.voted === "true";
    const label = voted
      ? tOr(t, "wiki.template.voted", "Voted")
      : tOr(t, "wiki.template.vote", "Vote");
    return `<a href="#" class="g_round g_tmpl_vote${
      voted ? " g_tmpl_voted" : ""
    }" data-eid="${escapeHtml(eid)}" data-choice="${escapeHtml(choice)}">${escapeHtml(
      label
    )}</a>`;
  }

  if (n === "voted") {
    const records = asArr(obj.records ?? obj.list ?? p.records);
    if (!records.length) {
      return `<div class="g_tmpl_login">${escapeHtml(
        tOr(t, "wiki.template.empty", "No entries yet.")
      )}</div>`;
    }
    const rows = records
      .map((it) => {
        const r = asObj(it);
        const choice = s(r.choice);
        const percent = Math.max(0, Math.min(100, n2(r.percent)));
        const count = s(r.voted ?? r.count);
        return `<div class="g_vote_row"><span class="g_vote_label textfix">${escapeHtml(
          choice
        )}</span><span class="g_vote_track" aria-hidden="true"><i style="width:${percent}%"></i></span><span class="g_vote_count">${escapeHtml(
          count
        )}</span></div>`;
      })
      .join("");
    return `<div class="g_tmpl_votedlist">${rows}</div>`;
  }

  return `<div class="g_tmpl_login">${escapeHtml(
    tOr(t, "wiki.template.unknown", "Unknown template.")
  )}</div>`;
};

export const renderTemplateHtml = (
  t: TranslateFn,
  tmpl: WikiTemplate,
  resp: RespWikiTemplate
): string => sanitizeRenderedHtml(buildTemplateHtml(t, tmpl, resp));

type TemplateGroupKind = "cards" | "first" | "users" | "none";

const groupKindForTemplate = (name: string, renderedHtml: string): TemplateGroupKind => {
  const html = renderedHtml.trim();
  if (!html || html.includes("wiki-template-warning") || html.includes("g_tmpl_login")) {
    return "none";
  }
  const n = name.replace(/^_/, "");
  if (n === "event" || n === "event_chart" || n === "activity" || n === "chart") {
    return "cards";
  }
  if (n === "first") return "first";
  if (n === "user") return "users";
  return "none";
};

const PLACEHOLDER_RUN_RE =
  /(?:<div[^>]*\bclass="wiki-template-placeholder"[^>]*>(?:(?!<\/div>)[\s\S])*?<\/div>\s*)+/g;
const PLACEHOLDER_ITEM_RE =
  /<div([^>]*\bclass="wiki-template-placeholder"[^>]*)>(?:(?!<\/div>)[\s\S])*?<\/div>/g;

export const applyTemplateHtml = (
  html: string,
  templateBlocks: Array<string | undefined>
): string => {
  if (!templateBlocks.length) return html;

  return html.replace(PLACEHOLDER_RUN_RE, (run) => {
    const items: Array<{ kind: TemplateGroupKind; html: string }> = [];
    let match: RegExpExecArray | null;
    PLACEHOLDER_ITEM_RE.lastIndex = 0;
    while ((match = PLACEHOLDER_ITEM_RE.exec(run)) !== null) {
      const attrs = match[1] ?? "";
      const idxMatch = /data-template-idx="(\d+)"/.exec(attrs);
      if (!idxMatch) continue;
      const nameMatch = /data-template="([^"]*)"/.exec(attrs);
      const rendered = templateBlocks[Number(idxMatch[1])] ?? "";
      items.push({
        kind: groupKindForTemplate(nameMatch?.[1] ?? "", rendered),
        html: rendered,
      });
    }

    const out: string[] = [];
    let i = 0;
    while (i < items.length) {
      const cur = items[i];
      if (cur.kind === "none") {
        out.push(cur.html);
        i += 1;
        continue;
      }
      const group: string[] = [cur.html];
      let j = i + 1;
      while (j < items.length && items[j].kind === cur.kind) {
        group.push(items[j].html);
        j += 1;
      }
      const singleCls = group.length === 1 ? " is-single" : "";
      if (cur.kind === "cards") {
        out.push(`<div class="wiki-tmpl-grid${singleCls}">${group.join("")}</div>`);
      } else if (cur.kind === "first") {
        out.push(`<div class="wiki-tmpl-grid is-first${singleCls}">${group.join("")}</div>`);
      } else {
        out.push(`<div class="wiki-tmpl-user-grid">${group.join("")}</div>`);
      }
      i = j;
    }

    return out.join("");
  });
};
