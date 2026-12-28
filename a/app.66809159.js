const $ = (id) => document.getElementById(id);
const OFFLINE = !!window.__OFFLINE__;
const state = { snap: null, date: null, dates: [], review: null, filter: 0, poolSort: "boards", tags: new Set(), hist: null, douyin: null };

const TAGS = ["主线清晰", "分歧", "高潮兑现", "缩量", "放量", "高低切", "退潮", "空仓观察"];
const HIDE_IDX = new Set(["沪深300"]);  // 指数实时只留 5 个，沪深300 不展示

const fmtPct = (v) => `${v >= 0 ? "+" : ""}${Number(v).toFixed(2)}%`;
const cls = (v) => (v > 0.0001 ? "up-t" : v < -0.0001 ? "down-t" : "flat-t");
const yi = (v) => (v / 1e8).toFixed(Math.abs(v) / 1e8 >= 100 ? 0 : 1);
const wan = (v) => (v / 1e12).toFixed(2);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// 离线页内联了多日快照（window.__SNAPS__），按 ?date= 路由到对应那天 ——
// 早期只内联一份 __SNAP__，切日期后拿到的永远是同一份，盘前内容看起来"不变"。
function offlineSnaps() {
  if (window.__SNAPS__) return window.__SNAPS__;
  return window.__SNAP__ ? { [window.__SNAP__.date]: window.__SNAP__ } : {};
}

// 网页版把历史交易日拆成 data/<日期>.json：切到没内联的日期时才取，取回后缓存在 __SNAPS__ 里。
const __snapFetch = new Map();
async function ensureSnap(date) {
  const snaps = offlineSnaps();
  if (snaps[date]) return snaps[date];
  if (!window.__DATA_BASE__ || !date) return null;
  let p = __snapFetch.get(date);
  if (!p) {
    p = fetch(window.__DATA_BASE__ + date + ".json", { cache: "no-cache" })
      .then((r) => {
        if (!r.ok) throw new Error("该日数据加载失败 " + r.status);
        return r.json();
      })
      .then((j) => {
        const s = j.snapshot || j;
        snaps[date] = s;
        return s;
      })
      .catch((e) => {
        __snapFetch.delete(date);
        throw e;
      });
    __snapFetch.set(date, p);
  }
  return p;
}

async function jget(url, opt) {
  if (OFFLINE) {
    if (url.startsWith("/api/snapshot")) {
      const m = /[?&]date=([^&]+)/.exec(url);
      const snaps = offlineSnaps();
      const d = m ? decodeURIComponent(m[1]) : "";
      let s = null;
      if (d) {
        try {
          s = await ensureSnap(d);
        } catch (e) {
          s = null;
        }
      }
      s = s || snaps[window.__SNAP__?.date] || window.__SNAP__;
      if (!s) throw new Error(d ? "该日数据加载失败，请检查网络后重试" : "离线页缺少该日快照，请重新导出");
      return s;
    }
    if (url.startsWith("/api/dates"))
      return { dates: (window.__DATES__ || Object.keys(offlineSnaps())).slice().sort().reverse() };
    if (url.startsWith("/api/history")) return window.__HIST__ || { trend: [] };
    if (url.startsWith("/api/journal/")) {
      const d = decodeURIComponent(url.split("/api/journal/")[1].split(/[?&]/)[0]);
      const all = window.__JOURNALS__ || [];
      return all.find((x) => x.date === d) || { date: d, score: 5, trades: "", pnl: "", review: "", plan: "", tags: [] };
    }
    if (url.startsWith("/api/journal")) {
      const items = window.__JOURNALS__ || (window.__REVIEW__ ? [window.__REVIEW__] : []);
      return { items };
    }
    if (url.startsWith("/api/douyin")) return window.__DOUYIN__ || { blogger: {}, videos: [] };
  }
  const r = await fetch(url, opt);
  if (!r.ok) throw new Error((await r.text()) || r.status);
  return r.json();
}

/* ================= 盘前 ================= */

/* 美股休市判定：亚洲早上看到的「隔夜」对应美股前一日盘。
   如果前一日是周中节假日（元旦 / 感恩节 / 圣诞等），当晚根本没有盘，
   就不能把更早一天的收盘当隔夜数据贴上去 —— 直接标「美股休息日」。 */
const US_HOLIDAYS = {
  "2025-01-01": "元旦", "2025-01-20": "马丁·路德·金日", "2025-02-17": "总统日",
  "2025-04-18": "耶稣受难日", "2025-05-26": "阵亡将士纪念日", "2025-06-19": "六月节",
  "2025-07-04": "独立日", "2025-09-01": "劳动节", "2025-11-27": "感恩节", "2025-12-25": "圣诞节",
  "2026-01-01": "元旦", "2026-01-19": "马丁·路德·金日", "2026-02-16": "总统日",
  "2026-04-03": "耶稣受难日", "2026-05-25": "阵亡将士纪念日", "2026-06-19": "六月节",
  "2026-07-03": "独立日（补休）", "2026-09-07": "劳动节", "2026-11-26": "感恩节", "2026-12-25": "圣诞节",
  "2027-01-01": "元旦", "2027-01-18": "马丁·路德·金日", "2027-02-15": "总统日",
  "2027-03-26": "耶稣受难日", "2027-05-31": "阵亡将士纪念日", "2027-06-18": "六月节（补休）",
  "2027-07-05": "独立日（补休）", "2027-09-06": "劳动节", "2027-11-25": "感恩节", "2027-12-24": "圣诞节（补休）",
  "2028-01-17": "马丁·路德·金日", "2028-02-21": "总统日", "2028-04-14": "耶稣受难日",
  "2028-05-29": "阵亡将士纪念日", "2028-06-19": "六月节", "2028-07-04": "独立日",
  "2028-09-04": "劳动节", "2028-11-23": "感恩节", "2028-12-25": "圣诞节",
};

function usClosedInfo(dateStr) {
  if (!dateStr) return null;
  const d = new Date(dateStr + "T00:00:00");
  if (isNaN(d.getTime())) return null;
  d.setDate(d.getDate() - 1);
  const wd = d.getDay();
  if (wd === 0 || wd === 6) return null;
  const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const name = US_HOLIDAYS[key];
  return name ? { date: key, name, md: key.slice(5) } : null;
}

function renderExternal(list, closed) {
  if (closed) {
    $("extGrid").innerHTML = `<div class="empty us-off">美股 ${esc(closed.md || closed.date)} 休市（${esc(closed.name)}） · 隔夜无外盘数据</div>`;
    return;
  }
  // 每个指数：名称后跟数据日期 + 隔夜涨跌幅大号 + 前一交易日涨跌幅小号，一眼看出“在加速还是在刹车”
  if (!list || !list.length) {
    // 老快照（v1）没采集隔夜外盘，明确说明，不要留一块无声的空白
    $("extGrid").innerHTML =
      `<div class="empty">该日快照为旧版结构，未采集隔夜外盘（道指 / 纳指 / 标普500）。从盘前态起的新快照才有这段数据。</div>`;
    return;
  }
  $("extGrid").innerHTML = list
    .map((x) => {
      const prev =
        x.prev_chg == null
          ? ""
          : `<span class="ex-p">前值 <b class="num ${cls(x.prev_chg)}">${fmtPct(x.prev_chg)}</b></span>`;
      // 日期紧跟指数名（11-12），比原来沉在底部更容易和右侧涨跌对上
      const dt = x.date ? `<i class="ex-d">${esc(x.date)}</i>` : "";
      return `<div class="ext ${x.chg > 0 ? "up" : x.chg < 0 ? "down" : ""}">
        <div class="n"><span>${esc(x.name)}${dt}</span><em>${esc(x.tag)}</em></div>
        <div class="v num">${Number(x.close).toLocaleString("en-US", { maximumFractionDigits: 2 })}</div>
        <div class="c-row">
          <span class="c num ${cls(x.chg)}">${fmtPct(x.chg)}</span>
          ${prev}
        </div>
      </div>`;
    })
    .join("");
}

function renderUsMood(m, closed) {
  if (closed) { $("usMood").innerHTML = ""; return; }
  if (!m || !m.text) {
    $("usMood").innerHTML = "";
    return;
  }
  const streak = "●".repeat(m.up_days) + "○".repeat(Math.max(0, m.days - m.up_days));
  $("usMood").innerHTML = `<div class="um ${m.tone}">
    <b class="um-tag">${esc(m.mood)}</b>
    <span class="um-txt">${esc(m.text)}</span>
    <span class="um-meta">近 ${m.days} 日 <span class="um-dots">${streak}</span> 涨 ${m.up_days} 天 · 累计 <b class="num ${cls(m.cum)}">${fmtPct(m.cum)}</b></span>
  </div>`;
}

function renderExpectation(exp, prev, actual) {
  exp = exp || {};
  prev = prev || {};
  // 老快照（v1）没采集盘前预期：显示明确说明，不能渲染成 undefined
  if (exp.score == null) {
    const has = actual && actual.score != null;
    $("expScore").textContent = "—";
    $("expLabel").textContent = "旧版快照未采集";
    $("expText").textContent =
      "该日快照为旧版结构，没有记录盘前预期（隔夜外盘、昨日情绪、预期分）。从 2026-11-12 起的新快照才有这段对照。";
    $("expPoints").innerHTML = "";
    $("expCmp").innerHTML = has
      ? `收盘实际 <b>${actual.score}</b> 分（${esc(actual.label || "")}） · 无盘前预期对照`
      : "";
    $("expPrev").innerHTML = "";
    $("expVerdict").innerHTML = "";
    return;
  }
  $("expScore").textContent = exp.score;
  $("expLabel").textContent = exp.label;
  $("expText").textContent = exp.text;
  $("expPoints").innerHTML = (exp.points || []).map((p) => `<div>${esc(p)}</div>`).join("");

  const hasActual = actual && actual.score != null;
  const gap = hasActual ? actual.score - exp.score : null;
  let cmp = prev.score != null
    ? `昨日 <b>${prev.score}</b> 分（${esc(prev.label || "")}） → 盘前预期 <b>${exp.score}</b> 分`
    : `盘前预期 <b>${exp.score}</b> 分`;
  if (hasActual) {
    const verdict =
      gap <= -8 ? "弱于预期，高开兑现失败" : gap >= 8 ? "强于预期，情绪延续" : "基本符合预期";
    cmp += ` → 盘中实际 <b>${actual.score}</b> 分（${esc(actual.label)}） · <span class="${gap >= 0 ? "up-t" : "down-t"}">${verdict}</span>`;
  }
  $("expCmp").innerHTML = cmp;
  $("expPrev").innerHTML = `<b>昨日收盘：</b>${esc(prev.summary || "")}`;
  const advice =
    exp.score >= 75
      ? "昨日已是高潮，开盘 30 分钟若不能放量创新高，按兑现处理，不追高。"
      : exp.score >= 60
      ? "可参与，但只在主线里做，首板不打缩量的。"
      : exp.score >= 45
      ? "轻仓试错，先看 10:00 前的涨停家数能否超昨日同期。"
      : "以观察为主，破位就降仓，不抄底。";
  $("expVerdict").innerHTML = `<b>盘前判断：</b>${esc(advice)}`;
}

// 美股 ETF → 板块（覆盖历史与当前两套名单）：同一板块的多只 ETF 合并取均值
const US_SECTOR = {
  SMH: "半导体", SOXX: "半导体",
  IBB: "生物科技", XBI: "生物科技",
  GDX: "黄金矿业", GDXJ: "黄金矿业",
  KWEB: "中概/中国", FXI: "中概/中国",
  XLK: "信息技术", XLC: "通信服务", ARKK: "颠覆创新",
  XLE: "能源", XOP: "油气开采", XLF: "金融", XLB: "原材料", XLI: "工业",
  XME: "金属矿业", URA: "铀与核电",
  LIT: "锂电池", TAN: "太阳能",
  XLV: "医疗保健", XLY: "可选消费", XLP: "必需消费", XLU: "公用事业", XLRE: "房地产",
  JETS: "航空", ITA: "军工航天", IGV: "软件服务", BOTZ: "机器人", CIBR: "网络安全",
};
// 宽基不计入板块排名，单列一行
const US_WIDE = [["SPY", "标普500"], ["QQQ", "纳指100"], ["DIA", "道指"], ["IWM", "罗素2000"]];
const US_WIDE_TICKERS = US_WIDE.map((x) => x[0]);

function usBoardsBlock(boards, skips) {
  // 隔夜美股收盘后的板块梳理：按「板块」排名，不按 ETF 只数排名。
  // 同板块多只 ETF（半导体＝SMH+SOXX、生物科技＝IBB+XBI、金矿＝GDX+GDXJ）合并取均值；
  // 宽基（SPY/QQQ/DIA/IWM）不计入板块排名，单列宽基行；涨跌前三只列同向板块。
  if (!boards || !boards.length) return "";
  const closeDate = (boards.slice().sort((a, b) => (b.chg ?? 0) - (a.chg ?? 0))[0] || {}).date || "";
  const fmtDay = (d) => (d && d.length === 8 ? `${+d.slice(4, 6)}-${+d.slice(6, 8)}` : "");

  const secMap = new Map();
  for (const b of boards) {
    if (US_WIDE_TICKERS.includes(b.ticker)) continue;
    const key = US_SECTOR[b.ticker] || String(b.label || b.ticker).replace(/\d+$/, "").trim();
    const cur = secMap.get(key) || { label: key, sum: 0, n: 0, tickers: [] };
    cur.sum += b.chg ?? 0;
    cur.n += 1;
    cur.tickers.push(b.ticker);
    secMap.set(key, cur);
  }
  const secs = [...secMap.values()].map((x) => ({
    label: x.label, tickers: x.tickers.sort(), chg: +(x.sum / x.n).toFixed(2),
  }));
  const up = secs.filter((x) => x.chg > 0).sort((a, b) => b.chg - a.chg).slice(0, 3);
  const dn = secs.filter((x) => x.chg < 0).sort((a, b) => a.chg - b.chg).slice(0, 3);
  const wide = US_WIDE.map(([t, n]) => ({ name: n, b: boards.find((x) => x.ticker === t) }))
    .filter((x) => x.b);

  const cell = (x) => `<div class="usb-row ${x.chg >= 0 ? "up" : "down"}">
      <i class="usb-dot"></i>
      <div class="usb-nm"><b>${esc(x.label)}</b><em>${esc(x.tickers.join(" / "))}</em></div>
      <span class="ch num ${cls(x.chg)}">${fmtPct(x.chg)}</span>
    </div>`;
  const emptyCol = (t) => `<div class="usb-row"><i class="usb-dot"></i>
      <div class="usb-nm"><b class="muted">${t}</b></div><span class="ch muted">—</span></div>`;
  const upN = secs.filter((x) => x.chg > 0).length;
  const dnN = secs.filter((x) => x.chg < 0).length;
  const etfN = boards.length - wide.length;

  return `<div class="usb">
      <div class="usb-h">隔夜美股板块 · ${esc(fmtDay(closeDate))} 收盘
        <span class="us-sub">${secs.length} 个板块 · ${etfN} 只 ETF 合并</span></div>
      ${wide.length ? `<div class="usb-wide">宽基${wide.map((w) => `<span class="num ${cls(w.b.chg)}">${esc(w.name)} ${fmtPct(w.b.chg)}</span>`).join(" · ")}</div>` : ""}
      <div class="usb-cols">
        <div class="usb-col"><div class="us-h up-h">涨幅前三<span class="us-cnt">收涨 ${upN} 个</span></div>
          ${up.length ? up.map(cell).join("") : emptyCol("无板块收涨")}</div>
        <div class="usb-col"><div class="us-h dn-h">跌幅前三<span class="us-cnt">收跌 ${dnN} 个</span></div>
          ${dn.length ? dn.map(cell).join("") : emptyCol("无板块收跌")}</div>
      </div>
      <div class="us-note">板块涨跌＝对应美股行业 / 主题 ETF 的收盘均值（同板块多只合并，宽基不计入排名）；
        不是官方板块指数，只判断隔夜方向，不代表 A 股对应板块同步涨跌
        ${(skips || []).length ? "。剔除：" + (skips || []).map(esc).join("；") : ""}</div>
    </div>`;
}

function usBoardsFromEtf(pm) {
  // 兜底：日常管线只产出 premarket.us_etf（板块 ETF 收盘），us_boards 是旧的手工回填字段。
  // 两者 ETF 池一致，这里把未结算(pending)的剔掉后转成 us_boards 的结构，避免面板空白。
  const e = (pm && pm.us_etf) || {};
  const md = String(e.market_date || "").replace(/-/g, "");
  return (e.items || [])
    .filter((x) => x && x.code && typeof x.chg === "number" && x.pending !== true)
    .map((x) => ({ ticker: x.code, label: x.name, chg: x.chg, date: md, group: x.group }));
}

function renderUsSectors(list, noProxy, pending, boards, boardSkips, closed) {
  // 按用户要求：只保留「板块涨幅前三 / 跌幅前三」这一块，
  // 原来的「题材 → 美股代理指数」清单整段下线（数据仍留在快照里备查）。
  if (closed) {
    $("usSectors").innerHTML = `<div class="empty us-off">美股 ${esc(closed.md || closed.date)} 休市（${esc(closed.name)}） · 隔夜无板块数据</div>`;
    return;
  }
  $("usSectors").innerHTML = usBoardsBlock(boards, boardSkips) ||
    `<div class="empty">无隔夜美股板块数据</div>`;
}

function renderNews(list) {
  const catName = { policy: "政策", catalyst: "催化", supply: "供给", market: "盘面" };
  const shown = list.slice(0, 8);
  $("newsList").innerHTML = shown.length
    ? shown
        .map(
          (n) => `<div class="news-item">
            <div class="t"><span class="cat ${esc(n.cat)}">${catName[n.cat] || "资讯"}</span>
              <a href="${esc(n.url)}" target="_blank" rel="noreferrer">${esc(n.title)}</a></div>
            <div class="s">${[esc(n.source || "资讯"), n.heat ? `热度 ${n.heat}` : (n.date ? `${esc(n.date)} 当日` : "")].filter(Boolean).join(" · ")}</div>
            <div class="x">${esc(n.summary)}</div>
          </div>`
        )
        .join("") +
      (list.length > shown.length
        ? `<div class="more">另有 ${list.length - shown.length} 条资讯（见导出的日报）</div>`
        : "")
    : `<div class="empty">无</div>`;
}

function renderDouyin(data, tradeDate) {
  // 多博主：每个博主一张卡片，按 trade_date 对齐当前交易日。
  // 正文优先级：chapters（平台章节要点）> summary（人工/整理要点）> subtitles（逐句口播）。
  const box = $("douyinSections");
  if (!box) return;
  const bloggers = ((data && data.bloggers) || []).filter((b) => b && b.name);
  const all = (data && data.videos) || [];

  const cardOf = (v) => {
    const chapters = Array.isArray(v.chapters) ? v.chapters : [];
    const summary = Array.isArray(v.summary) ? v.summary : [];
    const subs = v.subtitles || [];
    const sub = subs.length
      ? subs.map((s) => s.x || s.text || "").join(" · ")
      : v.subtitle_text || "";

    let main = "";
    if (chapters.length) {
      main += `<div class="card-h">章节要点</div>
        <ol class="paras">${chapters
          .map((c) => `<li><b>${esc(c.t || "")}</b> ${esc(c.x || c.text || "")}</li>`)
          .join("")}</ol>`;
    }
    if (summary.length) {
      main += `<div class="card-h">消息面要点</div>
        <ol class="paras">${summary.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>`;
    }
    if (!chapters.length && !summary.length && sub) {
      main = `<div class="dy-body">${esc(sub)}</div>`;
    }
    // 口播视频的画面信息卡（红鼻小丑这种）：逐帧 OCR 抓到的字幕条，给要点提供精确数字
    const cards = (v.paragraphs || []).filter((x) => x && (x.text || x.x));
    if (cards.length && !chapters.length) {
      main += `<div class="card-h">画面信息卡</div>
        <div class="dy-cards">${cards.map((c) => `<span class="dy-cd">${esc(c.text || c.x)}</span>`).join("")}</div>`;
    }
    const notes = [v.summary_note, v.source, v.author_note]
      .filter(Boolean)
      .map((n) => `<div class="note">${esc(n)}</div>`)
      .join("");
    const detail = subs.length
      ? `<details class="dy-sub"><summary>逐句对照 · ${subs.length} 句</summary>
           <ol>${subs
             .map((s) => {
               const tt = s.t != null ? s.t : s.first || 0;
               const mm = Math.floor(tt / 60);
               const ss = String(Math.round(tt % 60)).padStart(2, "0");
               return `<li><i>${mm}:${ss}</i>${esc(s.x || s.text || "")}</li>`;
             })
             .join("")}</ol>
         </details>`
      : "";
    const empty = !main && !detail && !notes
      ? `<div class="note">该条未提取到正文（可能是纯口播无字幕）</div>`
      : "";
    return `<div class="dy-item">
        <div class="hd">
          <span class="dt">${esc(v.screen_date || "")}</span>
          <a class="ttl" href="${esc(v.url)}" target="_blank" rel="noreferrer">${esc(v.title)}</a>
          <span class="dur">${esc(v.kind || "")}${v.duration ? " · " + Math.round(v.duration) + "s" : ""}</span>
          ${v.publish_time ? `<span class="pub" title="${esc(v.publish_time)}">${esc(v.publish_time.slice(11, 16))} 发布</span>` : ""}
        </div>
        ${main}
        ${notes}
        ${detail}
        ${empty}
      </div>`;
  };

  if (!bloggers.length) {
    box.innerHTML = `<div class="card"><h3>消息面 · 抖音博主</h3>
      <div class="empty">未配置抖音博主。在 data/douyin/index.json 中添加后重新导出。</div></div>`;
    return;
  }

  box.innerHTML = bloggers
    .map((b) => {
      const mine = all.filter((v) => (v.blogger_id || "hongbi") === b.id);
      const list = mine.filter((v) => v.trade_date === tradeDate);
      // 当日没有早报时，只允许回落到「更早的一期」。
      // 绝不能拿后一天的早报填到当天——那会出现「切到 11-26，却整段显示 11-27 的盘前消息」。
      const earlier = mine
        .filter((v) => String(v.trade_date || "") < String(tradeDate))
        .sort((a, b) => String(b.trade_date || "").localeCompare(String(a.trade_date || "")))[0];
      const stale = !list.length && earlier ? earlier : null;
      const later = list.length ? null : mine
        .filter((v) => String(v.trade_date || "") > String(tradeDate))
        .sort((a, b) => String(a.trade_date || "").localeCompare(String(b.trade_date || "")))[0];
      const hint = `${b.name} · 共收录 ${mine.length} 条${b.scope ? " · " + b.scope : ""}`;
      const body = list.length
        ? list.map(cardOf).join("")
        : stale
          ? `<div class="dy-stale">${esc(tradeDate)} ${all.some((v) => v.trade_date === tradeDate && String(v.kind || "").includes("周末")) ? "周末汇总 · 该博主本期未发" : "该博主当日无新稿"} · 以下是更早一期 ${esc(stale.screen_date || stale.trade_date)}</div>` + cardOf(stale)
          : `<div class="empty">${esc(tradeDate)} 该博主当日无新稿。${later ? "（下一期 " + esc(later.screen_date || later.trade_date) + " 属于后一交易日，不串到当天）" : ""}</div>`;
      return `<div class="card">
        <h3>消息面 · ${esc(b.name)} <span class="hint">${esc(hint)}</span></h3>
        <div class="dy-list">${body}</div>
      </div>`;
    })
    .join("");
}

function renderNotices(list, hotList, prevLadder, winD) {
  // 三档优先级：
  //  ⓪ 热门榜（人气标）重合 —— 人气最高的先看
  //  ① 与当日涨停 / 连板梯队重合的公告 —— 和复盘主线直接相关
  //  ② 严重异常波动 / 停牌 —— 不含普通异动的硬信号
  // 其余普通异动折叠，避免整卡铺满屏幕。
  // 排序口径：人气（热门榜名次越前越靠前）> 板数降序 > 炸板次数降序。
  const rows = Array.isArray(list) ? list.slice() : [];
  const hotRank = new Map();
  (Array.isArray(hotList) ? hotList : []).forEach((h) => {
    const c = String(h.code || "").split(".")[0];
    if (c) hotRank.set(c, Number(h.rank) || 99);
  });
  const hr = (n) => hotRank.get(String(n.code || "")) || 0;
  const boards = (n) => {
    const m = String(n.ladder_note || "").match(/涨停\s*(\d+)\s*板/);
    return m ? Number(m[1]) : 0;
  };
  const broken = (n) => {
    const m = String(n.ladder_note || "").match(/触板\s*(\d+)\s*次/);
    return m ? Number(m[1]) : 0;
  };

  const core = (n) => {
    const pick = (txt) => {
      let t = String(txt || "").trim();
      const short = String(n.stock || "").split(" ")[0];
      t = t.replace(/^[^:：]{1,8}[:：]\s*/, "");
      if (short && t.startsWith(short)) t = t.slice(short.length);
      for (let i = 0; i < 4; i++) {
        if (t.startsWith(":") || t.startsWith("：")) t = t.slice(1).trim();
        else if (t.startsWith("公司")) t = t.slice(2).trim();
        else if (t.startsWith("关于")) t = t.slice(2).trim();
        else if (t.startsWith("股份有限公司")) t = t.slice(6).trim();
        else break;
      }
      for (let i = 0; i < 3; i++) {
        const stripped = t.replace(/公告$/, "").replace(/性$/, "").replace(/的$/, "").trim();
        if (stripped === t) break;
        t = stripped;
      }
      return t;
    };
    const a = pick(n.title);
    const b = pick(n.summary);
    return (b && b.length < a.length ? b : a).replace(/公司股票交易异常波动/, "股票交易异常波动");
  };

  const row = (n, i) => `<div class="notice-item">
      <div class="st">${esc(n.stock)}${n.date ? `<span class="nd">${esc(n.date.slice(5))}</span>` : ""}</div>
      <div class="hoc">${hr(n) ? `<span class="hotc" title="热榜第 ${hr(n)} 名">🔥 ${hr(n)}</span>` : ""}</div>
      <div class="ti" title="${esc(n.title)}">${esc(core(n))}</div>
      <span class="lad">${n.in_ladder ? esc(n.ladder_note || "当日涨停池") : ""}</span>
      <span class="tg ${n.tag === "严重异动" || n.tag === "停牌" ? "high" : ""}">${esc(n.tag)}</span>
    </div>`;

  // 硬信号（严重异常波动 / 停牌）优先单独成组：即便是前日连板股，也归到硬信号里，
  // 避免像天普股份那种「4 板 + 停牌核查」被归到梯队组、硬信号档反而空掉。
  const hard = rows.filter((n) => n.tag === "严重异动" || n.tag === "停牌");
  const hotHit = rows.filter((n) => hr(n) > 0 && !hard.includes(n) && !n.in_ladder);
  const inLadder = rows.filter((n) => !hard.includes(n) && n.in_ladder);
  const rest = rows.filter((n) => !hard.includes(n) && !hr(n) && !n.in_ladder);

  const byHot = (a, b) => (hr(a) || 99) - (hr(b) || 99) || boards(b) - boards(a) || broken(b) - broken(a);
  const byBoard = (a, b) => boards(b) - boards(a) || broken(b) - broken(a) || (hr(a) || 99) - (hr(b) || 99);
  hotHit.sort(byHot);
  inLadder.sort(byBoard);
  hard.sort(byBoard);
  rest.sort(byBoard);

  const grpH = (t, n) => `<div class="us-h up-h" style="margin-top:2px">${t}<span class="us-sub">${n} 条</span></div>`;

  let gi = 0;
  const grp = (t, n) => grpH(`${"①②③④"[gi++]} ${t}`, n);

  $("noticeList").innerHTML = `
    ${hotHit.length ? grp("🔥 热榜（人气标）重合", hotHit.length) + hotHit.map((n, i) => row(n, i)).join("") : ""}

    ${grp(`与前一交易日（${(prevLadder && prevLadder.date || "").slice(5)}）连板梯队重合`, inLadder.length)}
    ${inLadder.length
      ? inLadder.map((n, i) => row(n, i)).join("")
      : `<div class="empty">前一交易日 ${(prevLadder && prevLadder.count) || 0} 只涨停 / 连板股，收盘后暂无收到公告</div>`}

    ${grp(`严重异常波动 / 停牌（${(winD && winD.start || "").slice(5)} 盘后至今）`, hard.length)}
    ${hard.length ? hard.map((n, i) => row(n, i)).join("") : `<div class="empty">前一交易日收盘后至今，无严重异常波动 / 停牌公告</div>`}

    ${rest.length
      ? `<details class="nt-more"><summary>其余普通异动 / 风险提示 ${rest.length} 条（点击展开）</summary>
          ${rest.map((n, i) => row(n, i)).join("")}</details>`
      : ""}
  `;
}

/* ================= 盘中 ================= */

function renderIndices(list, asOf) {
  $("idxHint").textContent = asOf ? (String(asOf).startsWith("实时") ? asOf : `快照 ${asOf}`) : "";
  const show = (list || []).filter((i) => !HIDE_IDX.has(i.name));
  $("idxGrid").innerHTML = show
    .map(
      (i) => `<div class="idx ${i.chg > 0 ? "up" : i.chg < 0 ? "down" : ""}">
        <div class="n">${esc(i.name)}</div>
        <div class="v num">${Number(i.price).toFixed(2)}</div>
        <div class="c num ${cls(i.chg)}">${fmtPct(i.chg)}</div>
        <div class="to num">${yi(i.turnover)} 亿</div>
      </div>`
    )
    .join("");
}

function renderBreadth(b, turn, sent, prev) {
  const total = b.up + b.down || 1;
  const upPct = (b.up / total) * 100;
  $("barUp").style.width = upPct + "%";
  $("barDown").style.width = 100 - upPct + "%";
  $("upTxt").innerHTML = `上涨 <b class="up-t">${b.up}</b> 家（${upPct.toFixed(1)}%）`;
  $("downTxt").innerHTML = `下跌 <b class="down-t">${b.down}</b> 家`;
  $("breadthScope").textContent = b.scope || "";

  $("statRow").innerHTML = [
    ["涨停", b.limit_up, "家", "up-t"],
    ["跌停", b.limit_down, "家", "down-t"],
    [turn.full ? "两市成交" : "盘中成交", wan(turn.half_day), "万亿", ""],
    ["最高板", sent.parts["最高板"], "板", "up-t"],
  ]
    .map(
      ([k, v, u, c]) =>
        `<div class="stat"><div class="k">${k}</div><div class="v num ${c}">${v}<small>${u}</small></div></div>`
    )
    .join("");

  // prev 可能是空对象（老快照没有隔夜段），只有真拿到昨日分数才算差值
  const hasPrev = prev && prev.score != null && sent.score != null;
  const d = hasPrev ? sent.score - prev.score : null;
  $("tempBox").innerHTML = `
    <div class="tv num ${sent.score >= 65 ? "up-t" : sent.score < 45 ? "down-t" : ""}">${sent.score}</div>
    <div class="tl"><b>${esc(sent.label)}</b>${hasPrev ? (d === 0 ? "与昨日持平" : `较昨日 ${d > 0 ? "+" : ""}${d} 分`) : "情绪温度"}</div>
    <div class="bar"><i style="width:${sent.score}%"></i></div>
    <div class="tl" style="text-align:right;max-width:190px">${esc(sent.advice)}</div>
    ${sent.live ? `<div class="tl small" style="text-align:right">实时 ${esc(sent.live)}</div>` : ""}`;
}

function renderLadder(st, broken) {
  const keys = Object.keys(st.ladder).map(Number).sort((a, b) => a - b);
  const max = Math.max(...keys.map((k) => st.ladder[k]));
  $("ladder").innerHTML = keys
    .map(
      (k) => `<div class="lv">
        <div class="cnt num">${st.ladder[k]}</div>
        <div class="bar" style="height:${10 + Math.sqrt(st.ladder[k] / max) * 54}px;opacity:${0.4 + 0.6 * (k / Math.max(...keys))}"></div>
        <div class="lbl">${k}板</div></div>`
    )
    .join("");

  $("sealBox").innerHTML = `
    <span>封板率 <b class="${broken.seal_rate < 40 ? "down-t" : "up-t"}">${broken.seal_rate}%</b></span>
    <span>炸板 <b>${broken.broken}</b> 家 / 曾涨停 <b>${broken.ever}</b> 家</span>
    <span>2 板以上 <b class="up-t">${st.above2}</b> 家</span>`;
}

/* ================= 赚钱效应：昨日涨停 → 今日表现 =================
   数据：快照 intraday.yest_effect（tools/build_yest_effect.py 盘后算好写入）。
   历史日 / 盘中快照 / 盘前态没有这个字段 → 整卡隐藏，不占位。 */
function renderYestCard(s) {
  const card = $("yestCard");
  if (!card) return;
  const y = s && s.phase !== "premarket" && s.intraday && s.intraday.yest_effect;
  if (!y || !y.n) { card.hidden = true; return; }
  card.hidden = false;
  const pct = (v) => `${v > 0 ? "+" : ""}${Number(v).toFixed(2)}%`;
  const md = (d) => String(d || "").slice(5);
  const t = y.today || {};
  const bits = [`昨日 ${md(y.src_date)} 涨停 ${y.n} 只 → 今日收盘`];
  if (t.limit_up != null) bits.push(`今日涨停 ${t.limit_up} 只`);
  if (t.limit_down != null) bits.push(`跌停 ${t.limit_down} 只`);
  if (t.sent_score != null) bits.push(`今日情绪 ${t.sent_score}（${t.sent_label || ""}）`);
  $("yestHint").textContent = bits.join(" · ");

  $("yestKpis").innerHTML = `
    <div class="ye-kpi"><div class="k">昨涨停今日均涨幅</div><div class="v num ${cls(y.avg_chg)}">${pct(y.avg_chg)}</div><div class="s">${y.n} 只等权${y.missing ? ` · 缺行情 ${y.missing} 只未计` : ""}</div></div>
    <div class="ye-kpi"><div class="k">红盘率</div><div class="v num">${y.red}/${y.n}<small>${y.red_rate}%</small></div><div class="s">今日收红家数</div></div>
    <div class="ye-kpi"><div class="k">大面（≤-7%）</div><div class="v num ${y.big ? "down-t" : ""}">${y.big} 只</div><div class="s">其中跌停 ${y.limit_down} 只</div></div>
    <div class="ye-kpi"><div class="k">晋级率</div><div class="v num">${y.promoted}/${y.n}<small>${y.promoted_rate}%</small></div><div class="s">晋级股均 ${pct(y.promoted_avg)} · 断板均 ${pct(y.broken_avg)}</div></div>`;

  $("yestLayers").innerHTML = (y.layers || []).map((l) => {
    const lab = l.boards === 1 ? "昨首板" : `昨${l.boards}板`;
    return `<tr>
      <td><span class="ye-lv">${lab}<em>（${l.n} 只）</em></span></td>
      <td class="num ${cls(l.avg_chg)}" style="font-weight:700">${pct(l.avg_chg)}</td>
      <td class="num">${l.red}/${l.n} <span class="muted">· ${l.red_rate}%</span></td>
      <td><span class="ye-pill ${l.promoted ? "p-ok" : "p-na"}">${l.promoted}/${l.n} → ${l.next_boards}板</span></td>
      <td><span class="ye-pill ${l.big ? "p-bad" : "p-na"}">${l.big} 只</span></td>
    </tr>`;
  }).join("");

  $("yestBars").innerHTML = `
    <div class="ye-bar"><div class="t">断板 ${y.broken} 只</div><div class="track"><div class="fill" style="width:${y.broken_red_rate}%"></div></div><div class="v num ${cls(y.broken_avg)}">${pct(y.broken_avg)} · 红 ${y.broken_red_rate}%</div></div>
    <div class="ye-bar"><div class="t">晋级 ${y.promoted} 只</div><div class="track"><div class="fill red" style="width:${y.promoted_red_rate}%"></div></div><div class="v num ${cls(y.promoted_avg)}">${pct(y.promoted_avg)} · 红 ${y.promoted_red_rate}%</div></div>`;

  const worst = y.big_list || [];
  $("yestChips").innerHTML = worst.length
    ? `<div class="lab">今日大面名单（昨涨停、今跌 ≤-7%，共 ${y.big} 只${worst.length > 10 ? "，列前 10" : ""}）</div>` +
      worst.slice(0, 10).map((r) => `<span class="ye-chip"><b>${esc(r.name)}</b><span>${r.boards}板</span><i>${pct(r.chg)}</i></span>`).join("")
    : `<div class="lab">今日没有跌幅 ≤-7% 的大面股</div>`;
}

/* ================= 涨停池 · 封板质量（并入「涨停池明细」表格，2026-12-27 二次调整） =================
   字段全部来自快照 intraday.limit_pool（同花顺板型 / 首封 + 收盘封单额 / 流通市值 / 换手 / 开板）；
   缺封单额与流通市值的老日期 / 补档日 → renderPool 自动隐藏这些列（.pool-tbl.no-q）。 */
function sealQuality(x) {
  const t = x.ths_type || "";
  const ft = String(x.ths_first || x.first_time || "").slice(0, 5);
  const broke = x.broke || 0;
  if (t === "一字板") return ["一字板", "q1"];
  if (t === "T字板") return ["T字板", "q2"];
  if (!ft) return ["—", "qn"];
  if (ft >= "14:00") return ["尾盘板", "q4"];
  if (broke >= 3) return ["反复开板", "q4"];
  if (ft <= "10:00" && broke <= 1) return ["早盘硬板", "q2"];
  return ["换手板", "q3"];
}

/* 封单/流通（%）：没有封单额或流通市值的返回 null（不拿 0 充数） */
function sealRatio(x) {
  return (typeof x.seal_amt === "number" && x.seal_amt >= 0 && x.float_cap > 0)
    ? (x.seal_amt / x.float_cap) * 100 : null;
}

/* 短线题材分类配色：盘中概念卡片与盘后延续度卡片共用同一套标签色 */
const CAT_TONE = {
  "AI算力": "c1", "半导体": "c2", "机器人": "c3", "电池新能源": "c4",
  "资源涨价": "c5", "医药": "c2", "AI终端": "c1", "低空军工": "c4",
  "题材情绪": "c5",
};
const catTone = (c) => CAT_TONE[c] || "other";

let TG_OPEN = null;   // 当前展开的板块（题材名）

// t_stocks / y_stocks 形如「北投科技2」：名称 + 板数
function fmtMoney(v) {
  if (typeof v !== "number" || !v) return "—";
  if (v >= 1e8) return (v / 1e8).toFixed(2).replace(/\.00$/, "") + "亿";
  return Math.round(v / 1e4) + "万";
}

function tgParse(x) {
  // t_stocks 有两种历史格式：字符串「名称N」与对象 {name, boards}，两种都认
  if (x && typeof x === "object") {
    return { name: String(x.name || x.code || ""), boards: Number(x.boards || 0) };
  }
  const m = String(x || "").match(/^(.*?)(\d+)$/);
  return m ? { name: m[1], boards: Number(m[2]) } : { name: String(x || ""), boards: 0 };
}

function tgDetailHTML(cat) {
  const s = state.snap || {};
  const it = s.intraday || {};
  const track = (it.zt_track || {}).rows || [];
  const panelRows = (it.zt_panel || {}).rows || [];
  const pool = it.limit_pool || [];
  const row = track.find((r) => r.cat === cat);
  const prow = panelRows.find((r) => r.cat === cat) || {};
  const poolMap = new Map();
  pool.forEach((x) => poolMap.set(String(x.name), x));

  // 今日新增板块在 zt_track 里可能还没有对应行，退回到 zt_panel.new_rows 自带的成分股
  const nrow = ((it.zt_panel || {}).new_rows || []).find((r) => r.cat === cat) || {};
  const today0 = (row ? row.t_stocks || [] : nrow.t_stocks || []).map(tgParse);
  const yst = (row ? row.y_stocks || [] : []).map(tgParse);
  const todayNames = new Map(today0.map((x) => [x.name, x.boards]));
  const yNames = new Set(yst.map((x) => x.name));
  const isNewFirst = (x) => (x.boards || 1) === 1 && !yNames.has(x.name);
  // 昨日该题材的票今天还涨停、但盘中按另一条涨停原因归到别的题材 → 仍算本题材承接，并入今日明细
  const carried = yst.filter((x) => poolMap.has(x.name) && !todayNames.has(x.name))
    .map((x) => ({ ...x, boards: poolMap.get(x.name).boards || x.boards, carry: true }));
  const today = today0.concat(carried);
  const tMax = today.reduce((m, x) => Math.max(m, x.boards), 0);

  // 组内极值标签：封单额最大（大封）· 成交额最大（大额）· 流通市值最大（大容量）
  // 盘中池的封单字段叫 seal、成交额叫 amount、流通市值可能缺；逐个字段兜底
  const EXTREME = [["seal_amt", "大封", "bf", "封单额最大"], ["amount", "大额", "am", "当日成交额最大"], ["float_cap", "大容量", "fc", "流通盘最大"]];
  const VAL = (stock, key) => {
    const q = stock || {};
    const cand = key === "seal_amt" ? [q.seal_amt, q.seal, q.order_amount]
      : key === "amount" ? [q.amount, q.turnover_amount, q.amt]
      : [q.float_cap, q.currency_value];
    const v = cand.find((z) => typeof z === "number" && z > 0);
    return typeof v === "number" ? v : undefined;
  };
  const winners = new Map();   // 股票名 -> Set(标签key)
  EXTREME.forEach(([key, label, cls, tip]) => {
    let best = null;
    today.forEach((x) => {
      const v = VAL(poolMap.get(x.name), key);
      if (typeof v === "number" && v > 0 && (!best || v > best.v)) best = { name: x.name, v };
    });
    if (best) {
      const tag = { key, label, cls, tip, v: best.v };
      if (!winners.has(best.name)) winners.set(best.name, []);
      winners.get(best.name).push(tag);
    }
  });

  const rrow = (x) => {
    const q = poolMap.get(x.name) || {};
    // 盘中池用 first_time，盘后同花顺池用 ths_time；取到哪个用哪个
    const tmRaw = q.ths_time || q.first_time || q.limit_up_time || "";
    const tm = tmRaw ? String(tmRaw).slice(0, 5) : "—";
    // 封板类型：同花顺给「一字板 / T字板 / 换手板」，展示时去掉「板」字做短标签
    const ft = String(q.ths_type || "").replace(/板$/, "");
    const ftCls = ft === "一字" ? " yz" : ft === "T字" ? " tz" : ft === "换手" ? " hs" : "";
    const win = (winners.get(x.name) || []).map((w) => `<span class="ft big ${w.cls}" title="该板块${esc(w.tip)}：${esc(fmtMoney(w.v))}">${w.label} ${fmtMoney(w.v)}</span>`).join("");
    return `<div class="tg-d-r" data-code="${esc(q.code || "")}">
        <b class="stk-link" data-code="${esc(q.code || "")}" data-name="${esc(x.name)}" title="看连板履历 · 板块地位 · 带动性">${esc(x.name)}</b><em class="cd">${esc(q.code || "")}</em>
        <span class="bd${x.boards >= 2 ? " hi" : ""}">${x.boards}板</span>
        ${x.carry ? `<span class="ft carry" title="昨日该题材的票，今天仍涨停，但盘中按另一条涨停原因归入其他题材">承接</span>` : ""}
        ${isNewFirst(x) ? `<span class="ft nf" title="昨日该板块没有，今天是新冒出的首板">新首板</span>` : ""}
        ${ft ? `<span class="ft${ftCls}" title="封板类型：${esc(q.ths_type || ft)}">${esc(ft)}</span>` : ""}
        <span class="tm num">${esc(tm)}</span>
        <span class="rs"${q.brief_reason ? ` title="来源：涨停简图 ${esc(q.brief_src || "")}"` : ""}>${esc(q.brief_reason || q.ths_reason || q.reason || q.l2 || "涨停原因未取到")}</span>
        ${win}
      </div>`;
  };
  // 今日曾涨停但已炸板未回封的名单（东财炸板池）
  const brokeNames = new Set(((it.broken_top || []) || []).map((x) => String(x.name)));
  const ychip = (x) => {
    // 状态要在「全市场今日涨停池」里查，不能只看本题材今日归类——
    // 昨日该题材的票今天若按另一条涨停原因归类，仍应算晋级/仍在；
    // 今天摸过涨停又炸板未回封的标「炸板」，今天压根没涨停才标「断板」
    const q = poolMap.get(x.name);
    const nowB = q ? (q.boards || 1) : null;
    const state = nowB == null ? (brokeNames.has(String(x.name)) ? "炸板" : "断板") : nowB > x.boards ? "晋级" : "仍在";
    return `<span class="tg-d-y${nowB != null ? " on" : ""}">${esc(x.name)}<b>${x.boards}板</b><i>${state}</i></span>`;
  };

  const carryTxt = carried.length ? `（含 ${carried.length} 只昨题材承接）` : "";
  return `<div class="tg-d-kpi">今日涨停 <i class="num">${today.length}</i> 只 · 最高 <i class="num">${tMax}</i> 板${carryTxt}${
      prow.concept ? `　·　${esc(prow.concept)} <b class="${cls(prow.chg)}">${fmtPct(prow.chg)}</b>` : ""}</div>
    <div class="tg-d-h">今日涨停明细（${today.length}）</div>
    <div class="tg-d-list">${today.length ? today.slice().sort((x, y2) => y2.boards - x.boards).map(rrow).join("") : `<div class="tg-d-empty">该题材今日没有涨停</div>`}</div>
    ${yst.length ? `<div class="tg-d-h y-h">昨日该题材（${yst.length}）</div>
    <div class="tg-d-ys">${yst.slice().sort((x, y2) => y2.boards - x.boards).map(ychip).join("")}</div>` : ""}`;
}

function tgSyncOpen() {
  const el = $("themeRow");
  if (!el) return;
  // 展开明细后立刻拉一次实时价（不等下一个 15s tick）
  setTimeout(() => { try { liveTick(); } catch (e) {} }, 300);
  [...el.querySelectorAll(".tg-rowx")].forEach((row) => {
    const on = !!TG_OPEN && row.getAttribute("data-cat") === TG_OPEN;
    row.classList.toggle("on", on);
    row.setAttribute("aria-expanded", on ? "true" : "false");
    const det = row.nextElementSibling;
    if (det && det.classList.contains("tg-detail")) {
      if (on) { det.innerHTML = tgDetailHTML(TG_OPEN); det.hidden = false; }
      else { det.hidden = true; det.innerHTML = ""; }
    }
  });
}

function renderThemeRow(panel) {
  const el = $("themeRow");
  if (!el) return;
  const rows = (panel && panel.rows) || [];
  if (!rows.length) { el.innerHTML = `<div class="empty">前一交易日涨停原因缺失，无法按题材跟踪</div>`; return; }
  if (TG_OPEN && !rows.some((r) => r.cat === TG_OPEN)) TG_OPEN = null;

  const trows = (((state.snap || {}).intraday || {}).zt_track || {}).rows || [];
  const track = new Map(trows.map((r) => [r.cat, r]));
  const nfOf = (tr) => {
    const yNames = new Set(((tr.y_stocks) || []).map((x) => tgParse(x).name));
    return ((tr.t_stocks) || []).map(tgParse).filter((x) => x.boards === 1 && !yNames.has(x.name)).length;
  };
  const items = rows.map((r) => {
    const tr = track.get(r.cat) || {};
    // 「其他概念」不是具体板块，只是归不了类的零散股合集：不挂状态徽标、不标新首板
    const isMisc = r.cat === "其他概念";
    const [lbl, badgeCls] = ZT_STATE[tr.state] || ["", "s-keep"];
    const nowTxt = tr.t_count != null ? `今 ${tr.t_count}只·${tr.t_max}板` : "今 —";
    const nf = typeof r.new_first === "number" ? r.new_first : nfOf(tr);
    return `<div class="tg-rowx ${esc(tr.state || "")}" data-cat="${esc(r.cat)}" role="button" tabindex="0" aria-expanded="false">
        <span class="tg-cat ${catTone(r.cat)}">${esc(r.cat)}</span>
        <span class="tg-cname">${esc(r.concept)}${r.src === "em" ? '<i style="font-style:normal;font-size:11px;color:#7c8ba1;margin-left:4px">东财</i>' : r.src === "self" ? '<i style="font-style:normal;font-size:11px;color:#7c8ba1;margin-left:4px">自算</i>' : ""}</span>
        <b class="tg-rowx-chg num ${r.chg == null ? "" : cls(r.chg)}">${r.chg == null ? "—" : fmtPct(r.chg)}</b>
        <span class="tg-meta">昨 ${r.y_count}只·${r.y_max}板</span>
        <span class="tg-meta now">${nowTxt}</span>
        ${!isMisc && nf > 0 ? `<span class="tg-nf" title="昨日该板块没有、今日新冒出的首板 ${nf} 只">+${nf} 新首板</span>` : ""}
        ${isMisc ? "" : `<span class="zt-badge ${badgeCls}">${lbl}</span>`}
        <i class="tg-caret">▾</i>
      </div>
      <div class="tg-detail" hidden></div>`;
  }).join("");
  const newRows = (panel && panel.new_rows) || [];
  const extra = newRows.map((r) => {
    const tr = track.get(r.cat) || {};
    return `<div class="tg-rowx newcat" data-cat="${esc(r.cat)}" role="button" tabindex="0" aria-expanded="false">
        <span class="tg-cat ${catTone(r.cat)}">${esc(r.cat)}</span>
        <span class="tg-cname">${esc(r.concept || "")}${r.src === "self" ? '<i style="font-style:normal;font-size:11px;color:#7c8ba1;margin-left:4px">自算</i>' : ""}</span>
        <b class="tg-rowx-chg num ${cls(r.chg)}">${r.chg == null ? "—" : fmtPct(r.chg)}</b>
        <span class="tg-meta">今 ${r.t_count}只·${r.t_max}板</span>
        <span class="tg-badge-new">新板块</span>
        <i class="tg-caret">▾</i>
      </div>
      <div class="tg-detail" hidden></div>`;
  }).join("");
  const chgNote = panel.live_chg_at
    ? `概念板块涨跌幅：东财板块指数实时 ${esc(panel.live_chg_at)} ·「自算」=当日该题材涨停股等权`
    : `概念板块涨跌幅：同花顺优先，缺项用东财板块指数补齐（${esc(panel.asof || "")} 收盘）·「自算」=当日该题材涨停股等权`;
  el.innerHTML = `<div class="tg-list">${items}${extra ? `<div class="tg-newsec"><span class="tg-lab">今日新增板块</span><span class="tg-newhint">昨日没有的板块，今日出现首板</span></div>${extra}` : ""}</div>
    <div class="tg-foot">昨日 ${esc(panel.prev || "")} 涨停题材 ${rows.length} 条 · ${chgNote} · 家数/封板/个股价随交易所同步 · 点任意一行在其下方展开涨停明细</div>`;

  const toggle = (rowEl) => {
    const cat = rowEl.getAttribute("data-cat");
    TG_OPEN = TG_OPEN === cat ? null : cat;
    tgSyncOpen();
  };
  el.onclick = (e) => {
    const rowEl = e.target.closest(".tg-rowx");
    if (rowEl) toggle(rowEl);
  };
  el.onkeydown = (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const rowEl = e.target.closest(".tg-rowx");
    if (rowEl) { e.preventDefault(); toggle(rowEl); }
  };
  tgSyncOpen();
}

function renderThemesThs(ths) {
  const el = $("themesThs");
  if (!el) return;
  const items = (ths && ths.items) || [];
  if (!items.length) { el.innerHTML = ""; return; }
  const miss = (ths.missing || []).length;
  el.innerHTML = `<span class="ths-tag">同花顺概念聚合 · ${esc(ths.asof || "")}</span>`
    + items.map((t) => `<span class="tg-chip" title="${esc(t.name)}${t.note ? "（" + esc(t.note) + "）" : ""}｜${esc(ths.asof || "")} 收盘${t.note ? "｜" + esc(t.note) : ""}">${esc(t.name)} <b class="${cls(t.chg)}">${fmtPct(t.chg)}</b></span>`).join("")
    + (miss ? `<span class="ths-miss">${esc((ths.missing || []).join("、"))} 暂无免费板块源，未显示</span>` : "");
}

/* 今日涨停题材（同花顺涨停复盘）：题材组 · 家数 · 最高板；hover 看组内个股与复盘理由 */
function renderThsReview(rev) {
  const el = $("thsGroups");
  if (!el) return;
  const groups = (rev && rev.groups) || [];
  if (!groups.length) { el.innerHTML = ""; return; }
  const st = (rev && rev.stats) || {};
  const list = (x) => x.items.map((i) => `${i.name}${i.boards}板`).join("、");
  el.innerHTML = `<span class="ths-tag">今日涨停题材 · ${groups.length} 组</span>`
    + groups.map((x) => `<span class="rg-grp${x.max_boards >= 3 ? " hot" : ""}" title="${esc(x.note || "")}｜${esc(list(x))}"><b>${esc(x.name)}</b>${x.count}只<span class="rg-mx">· 最高${x.max_boards}板</span></span>`).join("")
    + (st.promote_rate != null
      ? `<span class="ths-miss">晋级率 ${Number(st.promote_rate).toFixed(2)}% · 炸板率 ${Number(st.broken_rate).toFixed(2)}% · 竞价 ${st.auction_chg > 0 ? "+" : ""}${Number(st.auction_chg).toFixed(2)}%</span>`
      : "");
}

function renderThemes(list) {
  const groups = new Map();
  (list || []).forEach((t) => {
    const k = t.cat || "其他";
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  });
  const blocks = [...groups.entries()]
    .map(([cat, arr]) => {
      const avg = arr.reduce((s, t) => s + t.chg, 0) / arr.length;
      const sorted = [...arr].sort((a, b) => b.chg - a.chg);
      const picks = sorted.slice(0, 2);
      if (sorted.length > 3) picks.push(sorted[sorted.length - 1]);
      const chip = (t) =>
        `<span class="tg-chip" title="${esc(t.name)}｜今日 ${fmtPct(t.chg)}｜昨日 ${t.prev == null ? "—" : fmtPct(t.prev)}｜Δ ${t.delta == null ? "—" : fmtPct(t.delta)}">${esc(t.name)} <b class="${cls(t.chg)}">${fmtPct(t.chg)}</b></span>`;
      return `<div class="tg ${avg < 0 ? "dn" : ""}">
        <div class="tg-h"><span class="tg-cat ${catTone(cat)}">${esc(cat)}</span>
          <span class="tg-avg num ${cls(avg)}">${fmtPct(avg)}</span></div>
        <div class="tg-body">${picks.map(chip).join("")}</div>
        <div class="tg-n">${arr.length} 个概念 · 组内均值</div>
      </div>`;
    })
    .join("");
  $("themeRow").innerHTML = blocks || `<div class="empty">概念板块数据缺失</div>`;
}

/* ================= 盘后 ================= */

function renderRecap(s) {
  const it = s.intraday, prev = s.premarket.prev, dv = s.derived || {};
  const rows = (dv.breadth ? dv.breadth.rows : []).map((r) => {
    const now = r.now == null ? "-" : r.now;
    const was = r.prev == null ? "-" : r.prev;
    // 下跌家数 / 跌停家数：数字变大是坏事，Δ 的红绿要反过来，否则「+3045」会被当成利好
    const sign = r.inv ? -1 : 1;
    const d = r.diff == null ? "" : `<em class="${cls(r.diff * sign)}">${r.diff > 0 ? "+" : ""}${r.diff}</em>`;
    const nowHtml = r.now == null ? now : `<b class="${r.inv ? "down-t" : ""}">${now}</b>`;
    return [r.k, `${was} → ${nowHtml} ${r.unit} ${d}`];
  });

  // 指数行单独处理，保留指数指向
  const idx = it.indices;
  const head = idx
    .slice(0, 4)
    .map((i) => `${esc(i.name)} <b class="${cls(i.chg)}">${fmtPct(i.chg)}</b>`)
    .join("　");

  const turn = it.turnover;
  const brk = it.broken || {};
  const sealRow = brk.seal_rate == null
    ? "— 未披露封板数据"
    : `封板率 <b class="${brk.seal_rate < 40 ? "down-t" : "up-t"}">${brk.seal_rate}%</b>（封住 <b>${brk.sealed}</b> / 曾涨停 <b>${brk.ever}</b>）· 炸板 <b class="down-t">${brk.broken}</b>`;
  const rowsOut = [
    ["指数", head],
    ...rows,
    ["封板", sealRow],
    ["量能", turn.prev_full
      ? `${turn.full ? "全天" : "盘中"} <b>${wan(turn.half_day)}</b> 万亿（昨日全天 ${wan(turn.prev_full)} 万亿，${turn.full ? "环比" : "盘中达"} ${((turn.half_day / turn.prev_full) * 100).toFixed(0)}%）`
      : `${turn.full ? "全天" : "盘中"} <b>${wan(turn.half_day)}</b> 万亿`],
  ];
  if (dv.text) rowsOut.push(["概况", esc(dv.text)]);

  $("recap").innerHTML = rowsOut
    .map(([k, v]) => `<div class="rc"><div class="k">${k}</div><div class="v">${v}</div></div>`)
    .join("");
  $("recapVerdict").innerHTML = `<b>定性：</b>${dv.verdict ? dv.verdict.replace(/。/g, "。") : "待收盘后生成。"}`;
}

/* 涨停题材跟踪：以涨停原因归类，看昨日题材今日还在不在（家数/最高板/连板晋级） */
const ZT_STATE = {
  strong: ["延续", "s-strong"], keep: ["还有", "s-keep"], weak: ["剩 1 只", "s-weak"],
  fade: ["断板", "s-fade"], new: ["新", "s-new"],
};

let ZT_OPEN = null;   // 盘后题材跟踪：当前展开的板块

function ztSyncOpen() {
  const el = $("cont");
  if (!el) return;
  [...el.querySelectorAll(".zt-lrow")].forEach((row) => {
    const on = !!ZT_OPEN && row.getAttribute("data-cat") === ZT_OPEN;
    row.classList.toggle("on", on);
    row.setAttribute("aria-expanded", on ? "true" : "false");
    const det = row.nextElementSibling;
    if (det && det.classList.contains("tg-detail")) {
      if (on) { det.innerHTML = tgDetailHTML(ZT_OPEN); det.hidden = false; }
      else { det.hidden = true; det.innerHTML = ""; }
    }
  });
}

function renderZtTrack(t) {
  const el = $("cont");
  if (!el) return;
  if (!t || !t.rows || !t.rows.length) {
    el.innerHTML = `<div class="empty">昨日涨停池没有可用涨停原因，无法按题材跟踪</div>`;
    return;
  }
  // 三段排：今日还在出涨停的（按今日家数降序）→ 其他概念 → 断板的
  // 「其他概念」是兜底杂项桶，不并进「其余 N 个题材」的合计，也不参与主线统计
  const miscRows = t.rows.filter((r) => r.cat === "其他概念");
  const fadeRows = t.rows.filter((r) => r.cat !== "其他概念" && r.t_count === 0);
  const activeRows = t.rows.filter((r) => r.cat !== "其他概念" && r.t_count > 0);
  // 列表最多展开 ZT_HEAD 行，超出的并成「其余 N 个题材」一行；两处必须用同一个阈值，
  // 否则被折叠的题材会既出现在列表里、又被算进「其余」，同一批票被数两遍（2026-11-23 修）。
  const ZT_HEAD = 14;
  const head = activeRows.slice(0, ZT_HEAD);
  const rest = activeRows.slice(ZT_HEAD);
  const rowHtml = (r) => {
    // 「其他概念」只是没法归类的零散票凑成的桶，不是具体板块，所以不挂状态徽标
    const isMisc = r.cat === "其他概念";
    const [label, badgeCls] = isMisc ? ["", ""] : (ZT_STATE[r.state] || ["", ""]);
    return `<div class="zt-lrow ${isMisc ? "misc" : r.state}" data-cat="${esc(r.cat)}" role="button" tabindex="0" aria-expanded="false">
      <span class="zt-cat">${esc(r.cat)}</span>
      <span class="zt-num">昨 <b class="num">${r.y_count}</b>只·${r.y_max}板<i>→</i>今 <b class="num ${r.t_count > r.y_count ? "up-t" : r.t_count === 0 ? "down-t" : ""}">${r.t_count}</b>只·${r.t_max}板</span>
      ${label ? `<span class="zt-badge ${badgeCls}">${label}</span>` : ""}
      <i class="tg-caret">▾</i>
    </div>
    <div class="tg-detail" hidden></div>`;
  };
  const headHtml = head.map(rowHtml).join("") + miscRows.map(rowHtml).join("") + fadeRows.map(rowHtml).join("");
  const restNames = rest.slice(0, 3).map((r) => esc(r.cat)).join("、") + (rest.length > 3 ? " 等" : "");
  const tailRow = rest.length
    ? `<div class="zt-row plain"><span class="zt-cat">其余 ${rest.length} 个题材（${restNames}）</span>
        <span class="zt-num"><b class="num">${rest.reduce((s, r) => s + r.y_count, 0)}</b>只<i>→</i><b class="num">${rest.reduce((s, r) => s + r.t_count, 0)}</b>只</span>
        <span class="zt-badge s-keep">小分支</span></div>`
    : "";
  const hot = (t.hot_tags || []).map((x) => `<span class="zt-chip">${esc(x.tag)} <b class="${x.t ? "" : "down-t"}">${x.y}→${x.t}</b></span>`).join("");
  const faded = (t.faded_tags || []).map((x) => `<span class="zt-chip fade">${esc(x.tag)} <b class="down-t">断</b></span>`).join("");
  const fresh = (t.new_tags || []).map((x) => `<span class="zt-chip fresh">${esc(x.tag)} <b class="up-t">${x.t}只</b></span>`).join("");
  const promoted = (t.promoted_names || []).slice(0, 6).map(esc).join("、");
  if (ZT_OPEN && !t.rows.some((r) => r.cat === ZT_OPEN)) ZT_OPEN = null;
  el.innerHTML = `
    <div class="zt-top">
      <b class="num ${t.expanding >= t.y_themes * 0.4 ? "up-t" : t.expanding ? "" : "down-t"}">${t.expanding}/${t.y_themes}</b>
      <span>个题材今天家数没缩（延续 ${t.kept} · 缩量 ${t.shrinking} · 断板 ${t.died}）</span>
      <em>${esc(t.prev || "")} → ${esc(t.asof || "")}</em>
    </div>
    <div class="zt-kpi">连板晋级 <b class="num">${t.promoted}/${t.y_multis}</b>${promoted ? `（${promoted}）` : ""}　·　昨日题材 ${t.y_themes} 条，今日 ${t.kept} 条还在出涨停</div>
    <div class="zt-list">${headHtml}${tailRow}</div>
    ${hot || faded ? `<div class="zt-tags">${hot}${faded}</div>` : ""}
    ${fresh ? `<div class="zt-tags"><span class="zt-lab">今日新起</span>${fresh}</div>` : ""}
    ${t.focus ? `<div class="zt-focus">主线聚焦：<b>${esc(t.focus)}</b></div>` : ""}
    <div class="zt-txt">${esc(t.text)}</div>`;

  const toggle = (rowEl) => {
    const cat = rowEl.getAttribute("data-cat");
    ZT_OPEN = ZT_OPEN === cat ? null : cat;
    ztSyncOpen();
  };
  el.onclick = (e) => {
    const rowEl = e.target.closest(".zt-lrow");
    if (rowEl) toggle(rowEl);
  };
  el.onkeydown = (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const rowEl = e.target.closest(".zt-lrow");
    if (rowEl) { e.preventDefault(); toggle(rowEl); }
  };
  ztSyncOpen();
}

function renderContinuity(dv) {
  const c = dv && dv.continuity;
  if (!c || !c.leaders || !c.leaders.length) {
    $("cont").innerHTML = `<div class="empty">缺少昨日涨跌幅，无法计算延续度</div>`;
    return;
  }
  const isConcept = c.scope === "concept";
  const items = c.leaders
    .map(
      (x) => `<div class="cc ${x.chg > 0 ? "keep" : "lost"}">
        <div class="nm">${isConcept ? `<span class="cc-cat ${catTone(x.cat)}">${esc(x.cat || "其他")}</span>` : ""}${esc(x.name)}</div>
        <div class="v num">${fmtPct(x.prev)} <span class="ar">→</span> <b class="${cls(x.chg)}">${fmtPct(x.chg)}</b></div>
      </div>`
    )
    .join("");
  const cats = (c.cats || [])
    .map(
      (k) => `<span class="cs" title="${esc(k.cat)}｜今日 ${fmtPct(k.chg)}｜昨日 ${fmtPct(k.prev)}｜Δ ${k.delta >= 0 ? "+" : ""}${k.delta}｜${k.n} 个概念"><i>${esc(k.cat)}</i><b class="${cls(k.chg)}">${fmtPct(k.chg)}</b></span>`
    )
    .join("");
  $("cont").innerHTML =
    `<div class="cc-sum"><b class="num ${c.grade === "high" ? "up-t" : c.grade === "mid" ? "" : "down-t"}">${c.kept}/${c.total}</b>
      <span>昨日领涨${isConcept ? "概念" : "行业"}今日仍收红</span></div>
     <div class="cc-list">${items}</div>
     ${cats ? `<div class="cc-cats">${cats}</div>` : ""}
     ${c.focus ? `<div class="cc-focus">主线聚焦：<b>${esc(c.focus)}</b></div>` : ""}
     <div class="cc-txt">${esc(c.text)}</div>`;
}

/* ---------- 盘后：前 10 热门股 10 / 30 日涨幅偏离 ---------- */
/* 「全市场超涨跟踪」模块已按用户要求移除（2026-11-16）；数据仍在快照 postmarket.overheat 中，异动跟踪与公告对账仍依赖 */
function renderOverheat(oh) { /* removed */ }
function renderRegime(oh) {
  const box = $("rgCards");
  if (!box) return;
  const list = (oh && oh.list) || [];
  const sim = (oh && oh.sim) || {};
  const reg = (oh && oh.regime) || {};
  const per = reg.per || {};
  const T10 = 100, T30 = 200;
  const dpct = (v) => (v == null ? "—" : `${v >= 0 ? "+" : ""}${Number(v).toFixed(2)}%`);
  const gt = (v, t) => v != null && v > t;

  if (!list.length) {
    box.innerHTML = `<div class="empty">当日无在榜个股或该快照未生成</div>`;
    return;
  }

  const status = (x) => {
    const p = sim.per ? sim.per[x.code] : null;
    const r = per[x.code] || {};
    const now = gt(x.dev10, T10) || gt(x.dev30, T30) || !!r.hit;
    const next = (p ? (gt(p.d10_1, T10) || gt(p.d30_1, T30)) : false) || !!r.hit1;
    const two = (p ? (gt(p.d10_2, T10) || gt(p.d30_2, T30)) : false) || !!r.hit2;
    const cntOnly = r.hit && !gt(x.dev10, T10) && !gt(x.dev30, T30);
    if (now) return { k: 0, t: cntOnly ? "今日已触发·次数" : "今日已触发" };
    if (next) return { k: 1, t: "次日板触发" };
    if (two) return { k: 2, t: "次次日板触发" };
    return { k: 3, t: "均未触发" };
  };

  const card = (x) => {
    const p = (sim.per) ? sim.per[x.code] : null;
    const r = per[x.code] || {};
    const st = status(x);
    const v10 = gt(x.dev10, T10), v30 = gt(x.dev30, T30);
    const a10 = p ? p.d10_1 : null, a30 = p ? p.d30_1 : null;
    const b10 = p ? p.d10_2 : null, b30 = p ? p.d30_2 : null;
    const row = (lab, nowv, mid, far, t) => `<div class="oc-row">
        <span class="oc-k">${lab}</span>
        <span class="oc-now">现 <b class="num ${gt(nowv, t) ? "neg-hot" : ""}">${dpct(nowv)}</b></span>
        <span class="oc-arrow">→</span>
        <span class="oc-tag">次日板</span>
        <span class="oc-v num ${gt(mid, t) ? "neg-hot" : ""}">${mid == null ? "—" : dpct(mid).replace("%", "%")}</span>
        <span class="oc-tag">次次日板</span>
        <span class="oc-r"><b class="num ${gt(far, t) ? "neg-hot" : ""}">${dpct(far)}</b></span>
      </div>`;
    const ntxt = r.n == null ? "" : `<b class="${r.hit ? "on" : ""}">异动 ${r.n}/${r.need}</b> 次`
      + (r.n1 == null ? "" : ` · 次日板 <b class="${r.hit1 ? "on" : ""}">${r.n1}/${r.need}</b>`)
      + (r.n2 == null ? "" : ` · 次次日板 <b class="${r.hit2 ? "on" : ""}">${r.n2}/${r.need}</b>`);
    return `<div class="oc s${st.k}">
      <div class="oc-hd"><span class="oc-nm">${esc(x.name)}<i>${esc(x.industry || x.bench || x.code)}</i></span>
        <span class="oc-chip st${st.k}">${st.t}</span></div>
      <div class="rg-line"><span class="rg-cnt ${r.hit ? "on" : ""}">${ntxt}</span>
        <span class="rg-d3">3日偏离 ${dpct(r.dev3)}（异动线 ${r.thr != null ? r.thr : "—"}%）</span></div>
      ${row("10日", x.dev10, a10, b10, T10)}
      ${row("30日", x.dev30, a30, b30, T30)}
    </div>`;
  };

  const g = [[], [], [], []];
  list.forEach((x) => g[status(x).k].push(x));
  const sec = (t, arr) => (arr.length ? `<div class="oc-grp">${t} <b>${arr.length}</b> 只<span></span></div>` + arr.map(card).join("") : "");
  box.innerHTML = sec("今日已触发（交易所当日即公布）", g[0])
    + sec("次日板后触发", g[1])
    + sec("次次日板后触发", g[2])
    + sec("三日板后仍不触发", g[3]);

  const hint = $("rgHint");
  if (hint) hint.textContent = "交易所口径 · 次数为自算预判，实际以每日公告为准";
}

/* 「临近 100% 红线预警」模块已按用户要求移除（2026-11-16）；数据仍在快照 postmarket.overheat.near100 中 */
function renderNear(oh) { /* removed */ }
function renderHotStocks(hot) { /* removed */ }
/* 「历史情绪温度」卡片已按用户要求移除（2026-12-27）；数据仍在 /api/history 的 trend 里，要恢复把卡片和这段渲染一起还原即可 */
function renderTrend(hist, current) { /* removed */ }

/* ---------- 昨日计划 vs 今日执行 ---------- */

function renderPlanCmp(prevJ, curJ, prevDate) {
  // 交易计划 / 复盘手记模块已移除，缺元素就直接跳过
  if (!$("planCard") || !$("planCmp")) return;
  // prevDate 由页面持有（下一天的方向决定），不依赖 data-* 或日期比较
  if (!prevDate) {
    $("planCard").hidden = true;
    return;
  }
  $("planCard").hidden = false;
  const plan = (prevJ && prevJ.plan) || "";
  const trades = (curJ && curJ.trades) || "";
  if (!plan && !trades) {
    $("planCmp").innerHTML = `<div class="empty">${prevDate} 没写明日计划，${state.date} 也没写操作——这条对照就断了。今天补上，明天才有得比。</div>`;
    return;
  }
  $("planCmp").innerHTML = `
    <div class="pc">
      <div class="pc-h">${prevDate} 的明日计划（用来看今天）</div>
      <div class="pc-b">${plan ? esc(plan) : `<i>（未填写）</i>`}</div>
    </div>
    <div class="pc">
      <div class="pc-h">${state.date} 的实际操作</div>
      <div class="pc-b">${trades ? esc(trades) : `<i>（未填写）</i>`}</div>
    </div>
    <div class="pc-guide">对照这三件事：① 计划里的触发条件今天出现了吗？② 出现了有没有执行？③ 没出现却有操作，是什么让你改的主意？</div>`;
}

function renderPool(s) {
  const st = s.intraday.ladder_stats;
  const pool = s.intraday.limit_pool || [];
  const pooled = pool.some((x) => x.ths_group || x.brief_group);
  const cnt = {};
  pool.forEach((x) => { const k = x.ths_group || x.brief_group || x.cat || "未披露"; cnt[k] = (cnt[k] || 0) + 1; });
  const dist = pooled ? Object.entries(cnt).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(" · ") : "";
  // 封板质量列：只有拿到封单额 + 流通市值（收盘快照）才显示；老补档日 / 缺少字段时整组列隐藏（.no-q），表格和原来一样
  const hasQ = pool.some((x) => sealRatio(x) != null);
  const poolSort = hasQ && state.poolSort === "ratio" ? "ratio" : "boards";
  const qcnt = (names) => hasQ ? pool.filter((x) => names.includes(sealQuality(x)[0])).length : 0;
  const qSummary = hasQ ? `　封板质量：一字 ${qcnt(["一字板"])} · T字/早盘硬板 ${qcnt(["T字板", "早盘硬板"])} · 尾盘/反复开板 ${qcnt(["尾盘板", "反复开板"])}` : "";
  $("poolHint").textContent = `${st.count} 只 · 最高 ${st.max_boards} 板 · ${s.intraday.as_of || ""}`
    + (dist ? `　题材分布（${s.brief_only ? "简图" : "同花顺复盘"}）：${dist}` : "") + qSummary;
  $("poolTbl").classList.toggle("no-q", !hasQ);
  const qtip = $("poolQTip");
  if (qtip) qtip.hidden = !hasQ;

  const filters = [[0, `全部 ${st.count}`], [2, "2板以上"], [3, "3板以上"]];
  const sortBtns = hasQ
    ? `<span class="pf-sep"></span><span class="pf-lab">排序</span>` +
      [["boards", "连板序"], ["ratio", "封单/流通↓"]]
        .map(([v, t]) => `<button data-s="${v}" class="${poolSort === v ? "on" : ""}">${t}</button>`).join("")
    : "";
  $("poolFilters").innerHTML = filters
    .map(([v, t]) => `<button data-f="${v}" class="${state.filter === v ? "on" : ""}">${t}</button>`)
    .join("") + sortBtns;
  $("poolFilters").querySelectorAll("button[data-f]").forEach((b) =>
    b.addEventListener("click", () => {
      state.filter = Number(b.dataset.f);
      renderPool(state.snap);
    })
  );
  $("poolFilters").querySelectorAll("button[data-s]").forEach((b) =>
    b.addEventListener("click", () => {
      state.poolSort = b.dataset.s;
      renderPool(state.snap);
    })
  );

  let rows = pool.filter((x) => x.boards >= state.filter);
  if (poolSort === "ratio") {
    // 封单/流通 从高到低；缺比值的排最后，保持原相对顺序
    rows = rows
      .map((x, i) => ({ x, i, r: sealRatio(x) }))
      .sort((a, b) => (a.r == null && b.r == null ? a.i - b.i : a.r == null ? 1 : b.r == null ? -1 : b.r - a.r))
      .map((o) => o.x);
  }
  $("poolBody").innerHTML = rows.length
    ? rows
        .map((x) => {
          // 涨停简图优先；没有简图才退回同花顺复盘理由 / 接口原因，仍缺就如实标注
          const ths = x.brief_reason || x.ths_reason || "";
          const reason = ths || x.reason || "";
          const grp = x.brief_group || x.ths_group || "";
          const tag = grp ? `<span class="rg-grp-tag">${esc(grp)}</span>` : "";
          const first = String(x.ths_first || x.first_time || "").slice(0, 5);
          const lastRaw = x.ths_time || x.first_time || "";
          const last = String(lastRaw).slice(0, 5);
          const tip = [reason, x.ths_first ? `首封 ${x.ths_first}` : "", x.ths_time ? `末封 ${x.ths_time}` : "",
            x.ths_type || "", x.broke ? `炸板 ${x.broke} 次` : ""].filter(Boolean).join("｜");
          const cell = reason
            ? tag + `<span class="rc-txt" title="${esc(tip)}">${esc(reason)}</span>`
            : `<span class="rc-none">— 未披露涨停原因</span>`;
          // —— 封板质量（无数据时这些列被 .no-q 隐藏，单元格内容不显示） ——
          const q = sealQuality(x);
          const ratio = sealRatio(x);
          const sealTxt = typeof x.seal_amt === "number" && x.seal_amt > 0 ? `${(x.seal_amt / 1e8).toFixed(2)} 亿` : "—";
          const qTip = `封板类型：${q[0]}（同花顺板型 ${x.ths_type || "未披露"}｜首封 ${first || "—"}｜开板 ${x.broke || 0} 次）`;
          return `<tr>
            <td class="mono c-code" style="color:#6d7a91">${x.code}</td>
            <td><b class="stk-link" data-code="${esc(x.code)}" data-name="${esc(x.name)}" title="看连板履历 · 板块地位 · 带动性">${esc(x.name)}</b></td>
            <td class="board-pill num">${x.boards}</td>
            <td class="q-only"><span class="sq-q ${q[1]}" title="${esc(qTip)}">${q[0]}</span></td>
            <td class="q-only r mono" style="color:#8794ab" title="${esc(first ? "首封 " + first : "")}">${esc(first || "—")}</td>
            <td class="r mono c-last" style="color:#8794ab" title="${esc(lastRaw)}">${esc(last || "—")}</td>
            <td class="q-only r num sq-seal q-seal">${sealTxt}</td>
            <td class="q-only r"><span class="sq-ratio ${ratio != null && ratio >= 2 ? "hi" : ""}">${ratio != null ? ratio.toFixed(2) + "%" : "—"}</span></td>
            <td class="q-only r num q-turn">${x.turnover_rate != null ? Number(x.turnover_rate).toFixed(1) + "%" : "—"}</td>
            <td class="q-only r num q-broke">${x.broke || "—"}</td>
            <td class="reason-cell">${cell}</td></tr>`;
        })
        .join("")
    : `<tr><td colspan="11" class="empty">无</td></tr>`;
}

/* ================= 个股连板履历 · 板块地位 · 带动性 =================
   数据：data/zt_ledger.json（tools/build_zt_ledger.py 从全部快照逐日重算）
   入口：涨停池明细 / 题材明细里的股票名（.stk-link）、涨停池上方搜索框 */
let LEDGER = null, LEDGER_P = null, LD_FILLED = false, LD_OPEN_SEQ = 0;
function ldDataVersion(key) {
  // 数据版本跟随文件内容哈希（导出时注入），只有台账/分时真的变了 URL 才变，跨多个构建也能命中 PWA 缓存
  const m = window.__DATA_V__ || {};
  return m[key] || window.__BUILD__ || String(Date.now());
}

async function loadLedger(force) {
  if (!force && LEDGER) return LEDGER;
  if (!force && window.__LEDGER__) { LEDGER = window.__LEDGER__; return LEDGER; }
  if (force || !LEDGER_P) {
    const base = window.__DATA_BASE__ || "data/";
    LEDGER_P = fetch(base + "zt_ledger.json?v=" + encodeURIComponent(ldDataVersion("zt_ledger")) + (force ? "&r=" + Date.now() : ""), { cache: "no-cache" })
      .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then((j) => { LEDGER = j; return j; })
      .catch((e) => { LEDGER_P = null; throw e; });
  }
  return LEDGER_P;
}

const LD_G = {
  strong: ["强带动", "g-strong", "板块内第 1 个封板，且 15 分钟内 ≥2 只同板块个股跟风涨停"],
  mid: ["有带动", "g-mid", "板块内第 1 个封板，且 30 分钟内 ≥1 只同板块个股跟风涨停"],
  weak: ["弱带动", "g-weak", "板块内第 1 个封板但 30 分钟内无跟风；或板块内前 3 个封板且 30 分钟内 ≥1 只跟风"],
  none: ["无带动", "g-none", "不是板块内前 3 个封板，或封板后没有同板块个股跟随"],
  sole: ["独苗", "g-sole", "该板块当日只有它 1 只涨停"],
  misc: ["杂项不评", "g-misc", "归在「其他概念 / 独立逻辑」杂项桶，不是真板块，不评带动性"],
};
const LD_WD = ["日", "一", "二", "三", "四", "五", "六"];

function ldDate(d) {
  const p = String(d || "").split("-");
  if (p.length < 3) return { md: String(d || ""), wd: "" };
  const dt = new Date(+p[0], +p[1] - 1, +p[2]);
  return { md: `${p[1]}-${p[2]}`, wd: "周" + LD_WD[dt.getDay()] };
}
function ldDelta(sec) {
  const s = Math.max(1, Math.round(Number(sec) || 0));
  if (s < 60) return `+${s}秒`;
  const m = Math.round(s / 60);
  return m >= 60 ? `+${Math.floor(m / 60)}时${m % 60 ? (m % 60) + "分" : ""}` : `+${m}分`;
}
/* ---------- 视图（2026-12-23 改版）：方案1 连板天梯（主视图）+ 方案2 当日封板瀑布（点某一天展开） ----------
   天梯：横轴＝近 30 个交易日；柱高＝板数（★＝当日全市场最高板）；
         三条轨道＝板块热度（深红 当日第1 / 橙 第2-3 / 灰 第4+ / 斜纹 杂项桶不评）、板块内首封位次（金色 #1）、15 分内跟风柱（柱高＝家数，颜色＝强/中/弱/无）。
   瀑布：以它当天首次封板时刻为 0 点，横轴到 15:00（交易分钟，跨午休）；同板块其他个股按首次封板时间差打点；前 5/15/30 分钟打底色。 */
let LDX = null;

function ldMd(d) { return ldDate(d).md; }
function ldClockMin(t) {                      // "HH:MM(:SS)" → 当日分钟数；空字符串返回 NaN（补档日没有首封时间）
  const raw = String(t || "").trim();
  if (!raw) return NaN;
  const p = raw.split(":").map(Number);
  if (!p.length || isNaN(p[0])) return NaN;
  return p[0] * 60 + (p[1] || 0) + (p[2] || 0) / 60;
}
function ldTIdx(m) {                          // 交易分钟序号：09:25=0 → 11:30=125 ｜ 13:00=125 → 15:00=245
  if (isNaN(m)) return NaN;
  if (m <= 11 * 60 + 30) return Math.max(0, Math.min(125, m - (9 * 60 + 25)));
  return 125 + Math.max(0, Math.min(120, m - 13 * 60));
}
function ldGCls(g) {                          // 带动性 → 柱色类名
  return (g === "strong" || g === "mid" || g === "weak" || g === "misc") ? g : "none";
}

function ldRankCell(x) {                      // 板块热度色块
  if (x.ms) return `<span class="ldx-tc misc" title="杂项桶（不是具体板块，不参与排名）"><b class="r-full">杂</b><b class="r-solo">杂</b></span>`;
  const cls = x.tr === 1 ? "main" : (x.tr <= 3 ? "front" : "tail");
  const tip = `板块涨停 ${x.tc} 只 · 当日第 ${x.tr}/${x.tt}${x.td > 1 ? "（并列）" : ""}`;
  return `<span class="ldx-tc ${cls}" title="${esc(tip)}"><b class="r-full">${x.tr}/${x.tt}</b><b class="r-solo">${x.tr}</b></span>`;
}
function ldFirstCell(x) {                     // 板块内首封位次
  if (!x.fr) return `<span class="ldx-none">·</span>`;
  if (x.ms) return `<span class="ldx-tf misc" title="杂项桶内第 ${x.fr} 个封板（不代表板块地位）"><b class="r-full">#${x.fr}</b><b class="r-solo">${x.fr}</b></span>`;
  const cls = x.fr === 1 ? " first" : "";
  return `<span class="ldx-tf${cls}" title="板块内第 ${x.fr} 个封板${x.fd > 1 ? "（并列）" : ""}"><b class="r-full">#${x.fr}</b><b class="r-solo">${x.fr}</b></span>`;
}
function ldFolkCell(x) {                      // 15 分内跟风柱
  if (!x.ft) return `<span class="ldx-none">·</span>`;
  const n = x.f15 || 0;
  const h = 4 + Math.round(Math.min(n, 15) / 15 * 30);
  const cls = ldGCls(x.g);
  const gName = (LD_G[x.g] || LD_G.none)[0];
  const num = n ? `<i class="ldx-gv" style="bottom:${h + 2}px">${n}</i>` : "";
  return `<div class="ldx-gw" title="${esc(gName)} · 15分内跟风 ${n} 只"><i class="ldx-gb ${cls}" style="height:${h}px"></i>${num}</div>`;
}

function ldLadderRender(s, dates, code6) {
  const all = (s.days || []).slice().sort((a, b) => (a.d < b.d ? -1 : 1));
  if (!all.length) { LDX = null; return null; }
  // 时间轴＝台账里的全部交易日（不再固定截最后 30 天），横向可滑动；
  // 打开弹窗时由 openStock 按「当前看板日期」定位并默认选中，历史日也能看到当时的连板。
  let win = (dates || []).slice().sort();
  let wset = new Set(win);
  let wdays = all.filter((x) => wset.has(x.d));
  if (!wdays.length) { wdays = all; win = wdays.map((x) => x.d); }      // 台账缺日期轴时退化为只画有涨停的那几天
  if (!win.length) win = wdays.map((x) => x.d);
  const byD = {}; wdays.forEach((x) => { byD[x.d] = x; });
  const maxB = Math.max(...wdays.map((x) => x.b));
  const topDays = wdays.filter((x) => x.bt);
  const strongN = wdays.filter((x) => x.g === "strong").length;
  const firstN = wdays.filter((x) => x.fr === 1 && !x.ms).length;
  const catsAll = {}, catsReal = {};
  wdays.forEach((x) => {
    catsAll[x.cat] = (catsAll[x.cat] || 0) + 1;
    if (!x.ms) catsReal[x.cat] = (catsReal[x.cat] || 0) + 1;
  });
  const mainCat = Object.entries(catsReal).sort((a, b) => b[1] - a[1])[0];
  const catTxt = Object.entries(catsAll).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${esc(k)}×${n}`).join(" · ");

  // ① 一句话结论（覆盖台账全部区间，与下方可滑动的全量时间轴一致）
  const rangeTxt = win.length ? `区间 ${ldMd(win[0])} ~ ${ldMd(win[win.length - 1])}` : "";
  const sum = `<div class="ldx-sum">
      <span>全部 <b>${win.length}</b> 个交易日</span>
      <span>涨停 <b>${wdays.length}</b> 次</span>
      <span>最高 <b class="up-t">${maxB}</b> 板</span>
      <span>全市场最高板 <b>${topDays.length}</b> 次${topDays.length ? `（${topDays.map((x) => ldMd(x.d)).join("、")}）` : ""}</span>
      ${mainCat ? `<span>主线 <b>${esc(mainCat[0])}×${mainCat[1]}</b></span>` : ""}
      <span>强带动 <b class="${strongN ? "up-t" : ""}">${strongN}</b> 次</span>
      <span>板块首封 <b>${firstN}</b> 次</span>
    </div>
    <div class="ldx-sub">${rangeTxt ? rangeTxt + "　·　" : ""}曾归板块：${catTxt || "—"}　·　左右滑动看更早 / 更晚，点柱子看个股，点上方板块看梯队 + 分时联动</div>
    <div class="ldx-top3" id="ldxTop3"></div>`;

  // ② 天梯三轨（加宽列宽，横向滚动；时间轴每日都标日期，列上方对应列出当日前三板块）
  const top3Map = (LEDGER && LEDGER.top3) || window.__TOP3__ || {};
  const bars = [], datesH = [], catsH = [], firstH = [], folkH = [], top3H = [];
  win.forEach((d, i) => {
    const x = byD[d];
    if (!x) {
      bars.push(`<div class="c"><div class="bwrap"><i class="ldx-zdot"></i></div></div>`);
      datesH.push(`<div class="c"><span class="ldx-dt">${d.slice(5)}</span></div>`);
      catsH.push(`<div class="c"><span class="ldx-none">·</span></div>`);
      firstH.push(`<div class="c"><span class="ldx-none">·</span></div>`);
      folkH.push(`<div class="c"><span class="ldx-none">·</span></div>`);
    } else {
      const crown = x.bt ? `<i class="ldx-crown" title="当日全市场最高板">★</i>` : "";
      bars.push(`<div class="c"><div class="bwrap"><div class="ldx-bar" style="height:calc(var(--bh) * ${x.b})">${crown}<span class="ldx-bv">${x.b}</span></div></div></div>`);
      datesH.push(`<div class="c"><span class="ldx-dt hi">${d.slice(5)}</span></div>`);
      catsH.push(`<div class="c">${ldRankCell(x)}</div>`);
      firstH.push(`<div class="c">${ldFirstCell(x)}</div>`);
      folkH.push(`<div class="c">${ldFolkCell(x)}</div>`);
    }
    const tp = (top3Map[d] || []).slice(0, 3);
    const lines = tp.map((t, k) => {
      const rk = t.rank || 1;
      const rcls = rk === 1 ? "r1" : (rk <= 3 ? "r2" : "r3");
      const own = !!x && !x.ms && t.name === x.cat;
      const tie = (t.tie != null) ? t.tie > 1 : tp.filter((o) => o.n === t.n).length > 1;
      const tip = `${t.name}：涨停 ${t.n} 只 · ${tie ? `并列第${rk}` : `第${rk}`}${own ? " · 本股所在板块" : ""}；点击查看该板块当天涨停梯队与分时联动`;
      return `<button type="button" class="lt ${rcls}${own ? " own" : ""}" data-b="${esc(t.name)}" title="${esc(tip)}" aria-label="${esc(tip)}" aria-pressed="false" onclick="ldOpenBoard(${i},${k})"><i></i><span>${esc(t.name)}</span></button>`;
    }).join("");
    top3H.push(`<div class="c">${lines}</div>`);
  });

  const gl = [];
  for (let k = 1; k <= maxB; k++) {
    gl.push(`<i class="ldx-gl" style="bottom:calc(var(--bh) * ${k})"></i><b class="ldx-yl" style="bottom:calc(var(--bh) * ${k} - 6px)">${k}</b>`);
  }

  // 整列透明点击层（只在有涨停的日子可点）
  const hits = win.map((d, i) => {
    const x = byD[d];
    if (!x) return `<button type="button" class="ldx-hit" disabled tabindex="-1" aria-hidden="true"></button>`;
    const dd = ldDate(d);
    const pos = x.ms ? "杂项桶（不排名）" : `${x.cat} 第${x.tr}/${x.tt}`;
    const drive = x.ft ? (LD_G[x.g] || LD_G.none)[0] : "带动性未评";
    const tip = `${dd.md} ${dd.wd} · ${x.b}板 · ${pos}${x.fr ? " · 首封#" + x.fr : ""} · ${drive}`;
    return `<button type="button" class="ldx-hit" data-i="${i}" title="${esc(tip)}" aria-label="${esc(tip)}" aria-pressed="false" onclick="ldSelectDay(${i})"></button>`;
  }).join("");

  const html = `${sum}
    <div class="ldx-cal" style="--n:${win.length}">
      <div class="ldx-scroll" id="ldxScroll" aria-label="连板天梯，可左右滑动查看更早或更晚的交易日">
        <div class="ldx-rows">
          <div class="ldx-row ldx-toprow">
            <div class="ldx-lab"><span class="l-full">每日前三<em>点板块展开</em></span><span class="l-solo">前三</span></div>
            <div class="ldx-cols">${top3H.join("")}</div>
          </div>
          <div class="ldx-row ldx-bars">
            <div class="ldx-lab"><span class="l-full">板数</span><span class="l-solo">板数</span></div>
            <div class="ldx-cols ldx-plot" style="height:calc(var(--bh) * ${maxB} + 26px)">${gl.join("")}${bars.join("")}</div>
          </div>
          <div class="ldx-row ldx-dates"><div class="ldx-lab"></div><div class="ldx-cols">${datesH.join("")}</div></div>
          <div class="ldx-row ldx-tr"><div class="ldx-lab"><span class="l-full">板块热度<em>名次/总数</em></span><span class="l-solo">板块热度</span></div><div class="ldx-cols">${catsH.join("")}</div></div>
          <div class="ldx-row ldx-tr"><div class="ldx-lab"><span class="l-full">板块内首封</span><span class="l-solo">首封位次</span></div><div class="ldx-cols">${firstH.join("")}</div></div>
          <div class="ldx-row ldx-tr ldx-tr-last"><div class="ldx-lab"><span class="l-full">15分内跟风<em>柱高=家数 · 颜色=评级</em></span><span class="l-solo">15分跟风</span></div><div class="ldx-cols">${folkH.join("")}</div></div>
          <div class="ldx-hits">${hits}</div>
        </div>
      </div>
      <div class="ldx-swipe">← 左右滑动看更早 / 更晚的交易日 · 点柱子看个股 / 点板块标签看梯队与分时联动 →</div>
    </div>
    <div class="ldx-legend">
      <span class="lgi"><i class="sw main"></i>板块当日第1</span>
      <span class="lgi"><i class="sw front"></i>第2–3</span>
      <span class="lgi"><i class="sw tail"></i>第4及以后</span>
      <span class="lgi"><i class="sw misc"></i>杂项桶（不评）</span>
      <span class="lgi lgap">带动：</span>
      <span class="lgi"><i class="swt strong"></i>强</span>
      <span class="lgi"><i class="swt mid"></i>中</span>
      <span class="lgi"><i class="swt weak"></i>弱</span>
      <span class="lgi"><i class="swt none"></i>无</span>
      <span class="lgi"><i class="gold">★</i>当日全市场最高板</span>
    </div>
    <div class="ldx-detail" id="ldxDetail"></div>`;

  LDX = { name: s.name || "", code: code6 || "", win, byD, wdays, sel: null, view: "relay", relay: false, board: null, home: null };
  return { html };
}

// 以打开弹窗时的看板日期为锚点选默认日：当天有涨停选当天；否则取锚点及之前最近一次涨停，再不行取锚点之后最近一次。
function ldPickSel(anchor) {
  if (!LDX || !LDX.wdays.length) return -1;
  const w = LDX.wdays;
  let pick = "";
  if (anchor && LDX.byD[anchor]) pick = anchor;
  else {
    let prev = "", next = "";
    for (const x of w) {
      if (anchor && x.d > anchor) { if (!next) next = x.d; }
      else prev = x.d;
    }
    pick = prev || next || w[w.length - 1].d;
  }
  return LDX.win.indexOf(pick);
}

// 把选中列滚到可见区（桌面居中；手机选中列靠左，右侧露出后续交易日）
function ldCenterCol(i, smooth) {
  const sc = $("ldxScroll");
  if (!sc || !LDX || i < 0) return;
  const cal = sc.closest ? sc.closest(".ldx-cal") : null;
  const cs = getComputedStyle(cal || sc);
  const lab = parseFloat(cs.getPropertyValue("--lab")) || 0;
  const gut = parseFloat(cs.getPropertyValue("--gut")) || 0;
  const cw = parseFloat(cs.getPropertyValue("--cw")) || 0;
  if (!cw) return;
  const max = Math.max(0, sc.scrollWidth - sc.clientWidth);
  const center = lab + (sc.clientWidth - lab) / 2;
  const raw = window.innerWidth <= 600 ? i * cw : lab + gut + i * cw + cw / 2 - center;
  const left = Math.max(0, Math.min(max, raw));
  if (smooth && sc.scrollTo) sc.scrollTo({ left, behavior: "smooth" });
  else sc.scrollLeft = left;
}

function ldRenderTop3(x) {
  const box = $("ldxTop3");
  if (!box) return;
  const map = (LEDGER && LEDGER.top3) || window.__TOP3__ || {};
  const top = (map[x.d] || []).slice(0, 3);
  if (!top.length) { box.innerHTML = ""; box.style.display = "none"; return; }
  box.style.display = "";
  const active = LDX && LDX.board;
  const chips = top.map((t, k) => {
    const rk = t.rank || 1;
    const rcl = rk === 1 ? "r1" : (rk <= 3 ? "r2" : "r3");
    const own = !x.ms && t.name === x.cat;
    const tie = (t.tie != null) ? t.tie > 1 : top.filter((o) => o.n === t.n).length > 1;
    const rkTxt = tie ? `并列第${rk}` : `#${rk}`;
    const on = active === t.name;
    return `<button type="button" class="ldx-t3 ${rcl}${own ? " own" : ""}${on ? " act" : ""}" data-t3="${k}" title="${esc(t.name)}：涨停 ${t.n} 只${tie ? "（并列）" : ""}${own ? " · 本股所在板块" : ""}；点击查看该板块当天涨停梯队与分时联动" aria-pressed="${on ? "true" : "false"}" onclick="ldTop3Click(${k})">
        <i class="rk${tie ? " tie" : ""}">${rkTxt}</i><b>${esc(t.name)}</b><em>${t.n}只</em>${own ? `<u>本股</u>` : ""}
      </button>`;
  }).join("");
  box.innerHTML = `<div class="hd"><span class="d">${ldMd(x.d)}</span><span class="t">涨停家数前三板块</span></div>
    <div class="chips">${chips}</div>
    <div class="note">按简图题材家数 · 剔除其他概念/公告 · 点板块看当天涨停梯队与分时联动</div>`;
}

function ldMarkSel(i) {
  const body = $("stkBody"); if (!body) return;
  body.querySelectorAll(".ldx-hit").forEach((b) => {
    const on = +b.dataset.i === i;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
  body.querySelectorAll(".ldx-dates .c").forEach((c, k) => {
    const dt = c.querySelector(".ldx-dt");
    if (dt) dt.classList.toggle("cur", k === i);
  });
}

function ldMarkBoardLt() {
  const body = $("stkBody"); if (!body) return;
  const i = LDX ? LDX.sel : -1;
  const bd = LDX ? LDX.board : null;
  body.querySelectorAll(".ldx-toprow .c").forEach((c, idx) => {
    c.querySelectorAll(".lt").forEach((b) => {
      const on = !!bd && idx === i && b.getAttribute("data-b") === bd;
      b.classList.toggle("act", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  });
}

function ldSelectDay(i) {
  if (!LDX) return;
  const x = LDX.byD[LDX.win[i]];
  if (!x) return;
  LDX.sel = i;
  LDX.board = null;
  ldRenderTop3(x);
  LDX.view = "relay";            // 默认：分时接力；没有分时文件的日子在 ldRenderDetail 里自动回退封板瀑布
  LDX.relay = false;
  ldMarkSel(i);
  ldMarkBoardLt();
  ldRenderDetail(i);
}

function ldTop3Click(k) {
  if (!LDX || LDX.sel == null) return;
  ldOpenBoard(LDX.sel, k);
}

function ldOpenBoard(i, k) {
  if (!LDX) return;
  const d = LDX.win[i];
  if (!d) return;
  const top3 = (((LEDGER && LEDGER.top3) || window.__TOP3__ || {})[d] || []).slice(0, 3);
  const tp = top3[k];
  if (!tp) return;
  if (LDX.sel === i && LDX.board === tp.name) { ldCloseBoard(); return; }
  const x = LDX.byD[d];
  LDX.sel = i;
  LDX.board = tp.name;
  LDX.view = "relay";
  LDX.relay = false;
  ldMarkSel(i);
  ldMarkBoardLt();
  ldRenderTop3(x || { d: d, ms: false, cat: "" });
  ldRenderBoard(i, k);
}

function ldCloseBoard() {
  if (!LDX || LDX.sel == null) return;
  const i = LDX.sel;
  const d = LDX.win[i];
  LDX.board = null;
  const x = LDX.byD[d];
  ldMarkSel(i);
  ldMarkBoardLt();
  if (x) { ldSelectDay(i); return; }
  ldRenderTop3({ d: d, ms: false, cat: "" });
  const det = $("ldxDetail");
  if (det) det.innerHTML = `<div class="ldb-hint">${ldMd(d)} 当天 ${esc(LDX.name || LDX.code)} 没有涨停记录；点有柱子的日期查看个股分时，或继续点日期上方的板块标签查看该板块涨停梯队与分时联动。</div>`;
}

// 点击弹窗左上角股票名：回到打开弹窗时的日期 + 个股分时详情初始状态（图1）
function ldResetToStock() {
  if (!LDX) return;
  const i = (LDX.home != null) ? LDX.home : LDX.sel;
  if (i == null || !LDX.win[i]) return;
  ldSelectDay(i);
  const body = $("stkBody");
  if (body) body.scrollTop = 0;
  requestAnimationFrame(() => { if (LDX) ldCenterCol(i, false); });
}

function ldWaterNote(x, hasIntraday, has60) {
  const g = LD_G[x.g] || LD_G.none;
  const gran = has60 ? "多数为 5 分钟粒度，个别北交所股票为 60 分钟粒度" : "5 分钟粒度";
  if (x.ms) {
    if (!x.ft) return hasIntraday
      ? `这一天是盘后补档，没有披露首次封板时间；它归在杂项桶（不是具体板块），不做板块联动与带动性评级。分时走势已按收盘价补档（${gran}，非逐笔），下方同桶个股仅按分时首次触板先后排列，不代表板块联动。`
      : "这一天是盘后补档，没有披露首次封板时间与分时数据；它归在杂项桶（不是具体板块），只看板数、板块热度与排名，不做联动与带动性评级。";
    return "它归在杂项桶（不是具体板块），排名、板块联动与带动性均不参与评比；同桶个股仅按时间先后排开，不代表板块联动。";
  }
  if (!x.ft) return hasIntraday
    ? (has60
      ? "这一天是盘后补档，没有披露首次封板时间，带动性不评级；分时走势已按收盘价补档（多数为 5 分钟粒度，个别北交所股票为 60 分钟粒度，非逐笔）。"
      : "这一天是盘后补档，没有披露首次封板时间，带动性不评级；分时走势已按 5 分钟收盘补档（5 分钟粒度，非逐笔）。")
    : "这一天是盘后补档，没有披露首次封板时间与分时数据，只看板数、板块热度与排名，不做带动性评级。";
  if (x.g === "sole" || x.tc <= 1) return `${esc(x.ft)} 封板，该板块当日只有它 1 只涨停（独苗），没有可比对象。`;
  const a = [];
  if (x.fr === 1) a.push(`${esc(x.ft)} 它是板块内第 1 个封板`);
  else a.push(`${esc(x.ft)} 它在板块内第 ${x.fr} 个封板${x.fd > 1 ? "（并列）" : ""}，不是首封`);
  if (x.fa) a.push(`封板后 5 分内 ${x.f5 || 0} 只、15 分内 ${x.f15 || 0} 只、30 分内 ${x.f30 || 0} 只跟风；当日板块 ${x.tc} 只涨停有 ${x.fa} 只在它之后封板`);
  else a.push("它封板后，同板块没有其他个股再涨停");
  let tail = ` ⇒ <b>${g[0]}</b>`;
  if (x.g === "none" && x.fr > 3) tail = `（不是板块内前 3 个封板，按口径不算带动）⇒ <b>${g[0]}</b>`;
  else if (x.g === "weak" && x.fr === 1) tail = `（首封但 30 分内没有跟风）⇒ <b>${g[0]}</b>`;
  else if (x.g === "weak") tail = `（前 3 个封板且 30 分内有跟风）⇒ <b>${g[0]}</b>`;
  return a.join(" → ") + tail;
}

function ldWaterfallHTML(x, st) {
  const g = LD_G[x.g] || LD_G.none;
  const dd = ldDate(x.d);
  const selfName = esc((st && st.name) || "");
  const ftMin = ldClockMin(x.ft);
  const hasT = !isNaN(ftMin);
  const f0 = hasT ? ldTIdx(ftMin) : 0;
  const T = hasT ? Math.max(1, 245 - f0) : 1;
  const fl = (x.fl || []).slice().sort((a, b) => a[1] - b[1]);
  const posOf = (sec) => Math.max(0, Math.min(100, (ldTIdx(ftMin + sec / 60) - f0) / T * 100));

  // 顶部标签
  const chips = ldDayChips(x);

  // 时间轴
  let chart = "";
  if (hasT) {
    const TICKS = [[35, "10:00", 1], [65, "10:30", 0], [95, "11:00", 1], [125, "11:30/13:00", 0], [155, "13:30", 1], [185, "14:00", 0], [215, "14:30", 1]];
    let ticks = `<span class="ldw-tk start" style="left:0">${esc(x.ft)}</span>`;
    TICKS.forEach(([idx, lab0, opt]) => {
      const p = (idx - f0) / T * 100;
      const noon = idx === 125;
      const lab = noon && f0 >= 110 ? "13:00" : lab0;            // 上午尾盘才封板的，午休刻度只写 13:00
      const minP = opt ? 12 : (noon ? 7 : 12);
      if (p >= minP && p <= 84) ticks += `<span class="ldw-tk${opt ? " opt" : ""}${p < 13 ? " rt" : ""}" style="left:${p.toFixed(2)}%">${lab}</span>`;
    });
    ticks += `<span class="ldw-tk end" style="left:100%">15:00</span>`;

    const marks = [5, 15, 30].filter((m) => T > m + 0.5).map((m) => ({ m, p: m / T * 100 }));
    const zones = marks.map(({ p }, i) => {
      const prev = i === 0 ? 0 : marks[i - 1].p;
      return `<i class="ldw-zone z${i + 1}" style="left:${prev.toFixed(2)}%;width:${(p - prev).toFixed(2)}%"></i>`;
    }).join("");
    const vls = marks.map(({ p }) => `<i class="ldw-vl" style="left:${p.toFixed(2)}%"></i>`).join("");
    const mks = marks.map(({ m, p }) => `<span class="ldw-mk${m === 5 ? " m5" : ""}" style="left:${p.toFixed(2)}%">+${m}′</span>`).join("");

    const selfLabel = `${esc(x.ft)} ${x.ty ? esc(x.ty) : "封板"}${x.fr === 1 && !x.ms ? " · 板块首封" : ""}`;
    let rows = `<div class="ldw-r self"><div class="nm">${selfName}</div><div class="tl"><i class="ldw-bar" style="width:16px"></i><i class="ldw-dot" style="left:0"></i><span class="ldw-dl" style="left:0">${selfLabel}</span></div></div>`;
    fl.forEach(([n, sec]) => {
      const p = posOf(sec);
      const lt = p > 66;
      rows += `<div class="ldw-r"><div class="nm">${esc(n)}</div><div class="tl"><i class="ldw-bar" style="width:${Math.max(0.5, p).toFixed(2)}%"></i><i class="ldw-dot" style="left:${p.toFixed(2)}%"></i><span class="ldw-dl${lt ? " lt" : ""}" style="left:${p.toFixed(2)}%">${ldDelta(sec)}</span></div></div>`;
    });
    if (x.fm) rows += `<div class="ldw-r more"><div class="nm">…</div><div class="tl"><span class="ldw-dl2">后面还有 ${x.fm} 只跟风（只画最早的 ${fl.length} 只）</span></div></div>`;
    else if (!fl.length) rows += `<div class="ldw-r more"><div class="nm"></div><div class="tl"><span class="ldw-dl2">它封板后，同板块没有其他个股再涨停</span></div></div>`;

    chart = `<div class="ldw-chart">
        <div class="ldw-axrow"><div class="nm"></div><div class="ax">${ticks}</div></div>
        <div class="ldw-axrow mk"><div class="nm"></div><div class="ax">${mks}</div></div>
        <div class="ldw-body"><div class="ldw-bg">${zones}${vls}</div>${rows}</div>
      </div>`;
  }

  const cnt = hasT ? `<div class="ldw-cnt"><span>${x.ms ? "同杂项桶随后封板" : "封板后同板块跟风"}</span><b>5分内 <em>${x.f5 || 0}</em></b><b>15分内 <em>${x.f15 || 0}</em></b><b>30分内 <em>${x.f30 || 0}</em></b><b>当日合计 <em>${x.fa || 0}</em>${x.ms ? "" : (x.tc ? `（板块共 ${x.tc} 只）` : "")}</b></div>` : "";

  return `<div class="ldw">
      <div class="ldw-hd"><span class="ldw-ttl">${dd.md} <em>${dd.wd}</em></span>${chips}${(st && st.relay) ? `<button type="button" class="ldr-tg" onclick="ldSwitchView()">看分时接力</button>` : ""}</div>
      ${chart}
      ${cnt}
      <div class="ldw-note">${ldWaterNote(x)}</div>
      ${x.rs ? `<div class="ldw-rs">涨停原因：${esc(x.rs)}</div>` : ""}
    </div>`;
}

/* ---------- 2026-12-24 新增：当日分时接力（方案C） ----------
   数据：data/intraday_<date>.json（tools/build_zt_intraday.py 收盘后抓，1 分钟涨跌幅%，242 个点）
   一只股票一行（主股 + 同板块当日涨停股，按首封时间从上到下），每行＝该股当天 1 分钟折线：
   蓝线＝还在爬，红线＝封在涨停（红线断回蓝线＝炸板），顶到行顶＝涨停价。
   没有分时文件的日子 / 杂项桶 / 没有首封时间 → 自动回退原来的「封板瀑布」。 */
let LD_INTRADAY = {}, LD_IP = {}, LD_RSEQ = 0;

function ldIntraday(date) {
  if (window.__INTRADAY__ && window.__INTRADAY__[date]) { LD_INTRADAY[date] = window.__INTRADAY__[date]; return Promise.resolve(LD_INTRADAY[date]); }
  if (LD_INTRADAY[date]) return Promise.resolve(LD_INTRADAY[date]);
  if (LD_IP[date]) return LD_IP[date];
  const base = window.__DATA_BASE__ || "data/";
  LD_IP[date] = fetch(`${base}intraday_${date}.json?v=${encodeURIComponent(ldDataVersion("intraday_" + date))}`, { cache: "no-cache" })
    .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then((j) => { LD_INTRADAY[date] = j; return j; })
    .catch((e) => { delete LD_IP[date]; throw e; });
  return LD_IP[date];
}

function ldPeers(x, code6) {
  // 同板块当日涨停股（不含杂项桶）；杂项桶只取同桶个股，按首封时间排 → 主股排第几位＝它在板块内的封板顺序
  const out = [];
  const stocks = (LEDGER && LEDGER.stocks) || {};
  for (const c in stocks) {
    const s = stocks[c];
    const d = (s.days || []).find((q) => q.d === x.d);
    if (!d || d.cat !== x.cat || (!!d.ms) !== (!!x.ms)) continue;
    const t = ldClockMin(d.ft);
    out.push({ code: c, name: s.name || c, rec: d, t: isNaN(t) ? 1e9 : t, self: c === code6 });
  }
  out.sort((a, b) => a.t - b.t || (a.self ? -1 : b.self ? 1 : 0));
  return out;
}

function ldBoardPeers(day, cat, leaderCode) {
  // 整个板块当日涨停股（不含杂项桶）：按首封时间排，主股=板块首封（p.self）
  const out = [];
  const stocks = (LEDGER && LEDGER.stocks) || {};
  for (const c in stocks) {
    const s = stocks[c];
    const d = (s.days || []).find((q) => q.d === day);
    if (!d || d.ms || d.cat !== cat) continue;
    const t = ldClockMin(d.ft);
    out.push({ code: c, name: s.name || c, rec: d, t: isNaN(t) ? 1e9 : t, self: c === leaderCode });
  }
  out.sort((a, b) => a.t - b.t || (a.self ? -1 : b.self ? 1 : 0) || ((b.rec.b || 0) - (a.rec.b || 0)) || a.code.localeCompare(b.code));
  return out;
}

const LDR_TICKS = [[0, "09:30", "start"], [60, "10:30", ""], [120, "11:30/13:00", "mid"], [181, "14:00", ""], [241, "15:00", "end"]];

function ldRelayRows(x, st, data, board) {
  const peers = board ? ldBoardPeers(x.d, board.name, board.leaderCode) : ldPeers(x, st.code || "");
  const stocks = (data && data.stocks) || {};
  const mainT = board ? board.mainT : ldClockMin(x.ft);
  const noFt = isNaN(mainT);
  const items = [];
  let skip = 0;
  peers.forEach((p) => {
    const ip = stocks[p.code];
    const arr = ip && ip.p;
    if (!arr || arr.length < 60) { skip++; return; }
    const mx = Math.max.apply(null, arr);
    if (!(mx > 0)) { skip++; return; }
    // SVG viewBox 242×20：x＝分钟点下标（0=09:30 … 241=15:00），y 把 0%→涨停 归一到 14.7→2.2
    const Y = (v) => 18.4 - (Math.max(-0.3, Math.min(1.03, v)) + 0.3) / 1.33 * 16.6;
    let pts = "", onRuns = [], run = null, sealIdx = -1;
    const norm = new Array(arr.length);
    for (let i = 0; i < arr.length; i++) {
      const v = arr[i] / mx;
      norm[i] = v;
      pts += (i ? " " : "") + i + "," + Y(v).toFixed(1);
      if (v >= 0.995) {
        if (sealIdx < 0) sealIdx = i;
        if (run) run.push(i); else { run = [i]; onRuns.push(run); }
      } else run = null;
    }
    if (sealIdx < 0) sealIdx = Math.max(0, arr.indexOf(mx));
    const onPts = onRuns.map((r) => r.length > 1
      ? `<polyline class="ldr-ln on" vector-effect="non-scaling-stroke" points="${r.map((i) => i + "," + Y(norm[i]).toFixed(1)).join(" ")}"/>`
      : `<line class="ldr-ln on" vector-effect="non-scaling-stroke" x1="${r[0]}" y1="${Y(norm[r[0]]).toFixed(1)}" x2="${r[0]}" y2="${Y(norm[r[0]]).toFixed(1)}"/>`).join("");
    const left = (sealIdx / 241 * 100).toFixed(2);
    const coarse = ip && ip.res === "60m";
    let top = "", sub = "";
    if (board) {
      const pft = p.t < 1e8;
      if (p.self) {
        top = `<b class="gold">首封</b>`;
        sub = (noFt ? "补档" : String(p.rec.ft || "").slice(0, 5)) + (coarse ? "·60分" : "");
      } else if (noFt) {
        top = `<b>同板块</b>`;
        sub = coarse ? "60分" : "";
      } else if (!pft) {
        top = `<b>—</b>`;
        sub = coarse ? "60分" : "";
      } else {
        const sec = Math.round((p.t - mainT) * 60);
        top = sec > 0 ? `<b>${ldDelta(sec)}</b>` : `<b>同步</b>`;
        sub = String(p.rec.ft || "").slice(0, 5) + (coarse ? "·60分" : "");
      }
    } else if (p.self) {
      top = `<b class="gold">${esc(x.ty || "封板")}</b>`;
      sub = (noFt ? "补档" : String(x.ft || "").slice(0, 5)) + (coarse ? "·60分" : "");
    } else if (noFt) {
      // 盘后补档日没有首封时间，不编造「早/晚多少分」，只按分时首次触板先后排列
      top = `<b>${x.ms ? "同杂项桶" : "同板块"}</b>`;
      sub = coarse ? "60分" : "";
    } else {
      const sec = Math.round((p.t - mainT) * 60);
      // sec = 跟风股首封 - 主股首封：>0 晚于主股（+2秒/+5分）；<0 比主股还早（早5分）；=0 同步
      top = sec > 0 ? `<b>${ldDelta(sec)}</b>` : (sec < 0 ? `<b class="early">早${ldDelta(-sec).replace("+", "")}</b>` : `<b>同步</b>`);
      sub = String(p.rec.ft || "").slice(0, 5) + (coarse ? "·60分" : "");
    }
    const bdN = p.rec && p.rec.b ? Number(p.rec.b) : 0;
    const bd = bdN ? `<i class="ldr-bd${bdN >= 2 ? " hot" : ""}">${bdN}板</i>` : "";
    items.push({
      sealIdx, self: !!p.self,
      html: `<div class="ldr-row${p.self ? " self" : ""}">
        <div class="nm"><span class="nm-t">${esc(p.name)}</span>${bd}</div>
        <div class="tl">
          <svg class="ldr-svg" viewBox="0 0 242 20" preserveAspectRatio="none" aria-hidden="true">
            <line class="ldr-base" vector-effect="non-scaling-stroke" x1="0" y1="${Y(0).toFixed(1)}" x2="242" y2="${Y(0).toFixed(1)}"/>
            <polyline class="ldr-ln" vector-effect="non-scaling-stroke" points="${pts}"/>${onPts}
          </svg>
          <i class="ldr-dot" style="left:${left}%"></i>
        </div>
        <div class="rt">${top}<span>${esc(sub)}</span></div>
      </div>`,
    });
  });
  // 补档日无首封时间：按 5 分钟收盘首次触板的先后排（主股优先），不声称是真实首封顺序
  if (noFt) items.sort((a, b) => a.sealIdx - b.sealIdx || (a.self ? -1 : b.self ? 1 : 0));
  return { rows: items.map((it) => it.html), skip };
}

function ldDayChips(x) {
  const g = LD_G[x.g] || LD_G.none;
  const chips = [];
  chips.push(`<span class="ldw-chip b">${x.b}板</span>`);
  if (x.bt) chips.push(`<span class="ldw-chip bt">全市场最高板${x.bd > 1 ? `（并列 ${x.bd} 只）` : "（唯一）"}</span>`);
  if (x.ms) {
    chips.push(`<span class="ldw-chip cat misc">${esc(x.cat)} · 杂项桶</span>`);
    chips.push(`<span class="ldw-chip">杂项桶 ${x.tc} 只 · 不排名</span>`);
  } else {
    chips.push(`<span class="ldw-chip cat">${esc(x.cat)}</span>`);
    chips.push(`<span class="ldw-chip">板块涨停 ${x.tc} 只 · 当日第 ${x.tr}/${x.tt}${x.td > 1 ? "（并列）" : ""}</span>`);
  }
  if (x.fr) chips.push(`<span class="ldw-chip${x.fr === 1 && !x.ms ? " gold" : ""}">${x.fr === 1 && !x.ms ? "板块首封 #1" : `${x.ms ? "桶内" : "板块内"}第 ${x.fr} 个封板`}</span>`);
  if (x.ft) chips.push(`<span class="ld-g ${g[1]}" title="${esc(g[2])}">${g[0]}</span>`);
  else chips.push(`<span class="ldw-chip">带动性未评（无首封时间）</span>`);
  return chips.join("");
}

function ldRelayHTML(x, st, data, canFall) {
  const dd = ldDate(x.d);
  const { rows, skip } = ldRelayRows(x, st, data);
  const hasFt = !!x.ft && !isNaN(ldClockMin(x.ft));
  // 历史日（新浪/Baostock 5 分钟收盘补档）文件里带 res:"5m"，文案随粒度切换
  const has60 = !!(data && data.stocks && Object.values(data.stocks).some((s) => s && s.res === "60m"));
  const is5m = !!(data && data.res === "5m");
  const unit = is5m ? "5 分钟" : "1 分钟";
  const gran = is5m ? " · 历史日按 5 分钟收盘补档" + (has60 ? "（个别北交所股票为 60 分钟粒度）" : "") : "";
  const order = hasFt ? "按首封先后" : (has60 ? "按首次触板先后（补档日无首封时间，个别 60 分钟粒度）" : "按 5 分钟首次触板先后（补档日无首封时间）");
  let ticks = "";
  LDR_TICKS.forEach(([i, lab, cls]) => {
    ticks += `<span class="ldr-tk ${cls}" style="left:${(i / 241 * 100).toFixed(2)}%">${lab}</span>`;
  });
  const cnt = hasFt
    ? `<div class="ldw-cnt"><span>封板后同板块跟风</span><b>5分内 <em>${x.f5 || 0}</em></b><b>15分内 <em>${x.f15 || 0}</em></b><b>30分内 <em>${x.f30 || 0}</em></b><b>当日合计 <em>${x.fa || 0}</em>${x.tc ? `（板块共 ${x.tc} 只）` : ""}</b></div>`
    : `<div class="ldw-cnt"><span>盘后补档：无首封时间，不统计 5/15/30 分跟风家数</span><b>板块共 <em>${x.tc || 0}</em> 只</b></div>`;
  const tg = canFall ? `<button type="button" class="ldr-tg" onclick="ldSwitchView()">看封板瀑布</button>` : "";
  const foot = hasFt
    ? `每行是它自己当天的 ${unit}走势：<b>红线＝封在涨停，蓝线＝还在爬</b>，红线断回蓝线＝炸板；行越靠下＝跟得越慢。`
    : `每行是它自己当天的 ${unit}走势：<b>红线＝封在涨停，蓝线＝还在爬</b>，红线断回蓝线＝炸板；补档日按分时收盘首次触板先后排列，不代表真实首封顺序${has60 ? "（个别北交所股票按 60 分钟收盘补档，曲线为粗粒度插值）" : ""}。`;
  return `<div class="ldw ldr">
      <div class="ldw-hd"><span class="ldw-ttl">${dd.md} <em>${dd.wd}</em></span>${ldDayChips(x)}${tg}</div>
      <div class="ldr-cap">当日分时接力 · ${order}（每行＝该股当天 ${unit}涨幅，顶到行顶＝涨停${gran}）<span class="ldr-k"><i class="k-on"></i>封在涨停</span><span class="ldr-k"><i class="k-off"></i>还在爬</span></div>
      <div class="ldr-chart">
        <div class="ldr-rows">${rows.join("")}</div>
        <div class="ldr-ax"><div class="nm"></div><div class="ax">${ticks}</div><div class="rt"></div></div>
      </div>
      ${cnt}
      <div class="ldw-note">${ldWaterNote(x, true, has60)}<br>${foot}${skip ? `（另有 ${skip} 只没有分时数据，未画出）` : ""}</div>
      ${x.rs ? `<div class="ldw-rs">涨停原因：${esc(x.rs)}</div>` : ""}
    </div>`;
}

/* ---------- 2026-12-27 新增：点日期上方前三板块 → 板块当天涨停梯队 + 分时联动预览 ---------- */
function ldBoardCtx(day, name) {
  const list = [];
  const stocks = (LEDGER && LEDGER.stocks) || {};
  for (const c in stocks) {
    const s = stocks[c];
    const rec = (s.days || []).find((q) => q.d === day);
    if (!rec || rec.ms || rec.cat !== name) continue;
    const t = ldClockMin(rec.ft);
    list.push({ code: c, name: s.name || c, rec, t: isNaN(t) ? 1e9 : t });
  }
  // 涨停梯队：板数从高到低；同高度按首封时间
  list.sort((a, b) => (Number(b.rec.b) || 0) - (Number(a.rec.b) || 0) || a.t - b.t || a.code.localeCompare(b.code));
  let leader = null;
  for (const p of list) {
    if (p.t >= 1e8) continue;
    if (!leader || p.t < leader.t || (p.t === leader.t && (Number(p.rec.b) || 0) > (Number(leader.rec.b) || 0))) leader = p;
  }
  if (!leader && list.length) leader = list[0];
  return { list, leader, mainT: leader && leader.t < 1e8 ? leader.t : NaN };
}

function ldBoardHTML(day, name, tp, data) {
  const ctx = ldBoardCtx(day, name);
  const list = ctx.list;
  const dd = ldDate(day);
  if (!list.length) return `<div class="ldb-hint">${dd.md} 「${esc(name)}」没有找到涨停梯队记录。</div>`;
  const x = LDX && LDX.byD && LDX.byD[day];
  const own = !!(x && !x.ms && x.cat === name);
  const maxB = list.reduce((m, p) => Math.max(m, Number(p.rec.b) || 0), 0);

  // ① 涨停梯队：按连板高度分组
  const tiers = [];
  for (let i = 0; i < list.length;) {
    const b = Number(list[i].rec.b) || 0;
    const grp = [];
    while (i < list.length && (Number(list[i].rec.b) || 0) === b) { grp.push(list[i]); i++; }
    tiers.push({ b, grp });
  }
  const ladderHTML = tiers.map(({ b, grp }) => {
    const tcls = b >= 3 ? "hot" : (b >= 2 ? "mid" : "low");
    const chips = grp.map((p) => {
      const tm = String(p.rec.ft || "").slice(0, 5);
      const lead = ctx.leader && p.code === ctx.leader.code;
      const tt = `${p.name}：${b}板${tm ? ` · 首封 ${p.rec.ft}` : ""}${lead ? " · 板块首封" : ""}`;
      return `<span class="ldb-stk${lead ? " lead" : ""}" title="${esc(tt)}"><b>${esc(p.name)}</b>${tm ? `<em>${esc(tm)}</em>` : ""}</span>`;
    }).join("");
    return `<div class="ldb-tier ${tcls}"><span class="tb">${b}板<em>${grp.length}</em></span><div class="names">${chips}</div></div>`;
  }).join("");

  // ② 分时联动预览：整板块按首封先后一行一股（板块首封高亮）
  const { rows, skip } = ldRelayRows({ d: day }, { code: ctx.leader ? ctx.leader.code : "" }, data, {
    name, leaderCode: ctx.leader ? ctx.leader.code : "", mainT: ctx.mainT,
  });
  const hasFt = !isNaN(ctx.mainT);
  const stocks = (data && data.stocks) || {};
  const has60 = list.some((p) => stocks[p.code] && stocks[p.code].res === "60m");
  const is5m = !!(data && data.res === "5m");
  const unit = is5m ? "5 分钟" : "1 分钟";
  const gran = is5m ? " · 历史日按 5 分钟收盘补档" + (has60 ? "（个别北交所股票为 60 分钟粒度）" : "") : "";
  const order = hasFt ? "按首封先后" : (has60 ? "按首次触板先后（补档日无首封时间，个别 60 分钟粒度）" : "按 5 分钟首次触板先后（补档日无首封时间）");
  let ticks = "";
  LDR_TICKS.forEach(([i, lab, cls]) => {
    ticks += `<span class="ldr-tk ${cls}" style="left:${(i / 241 * 100).toFixed(2)}%">${lab}</span>`;
  });
  const lead = ctx.leader;
  const cnt = hasFt && lead
    ? `<div class="ldw-cnt"><span>首封后板块跟风</span><b>5分内 <em>${lead.rec.f5 || 0}</em></b><b>15分内 <em>${lead.rec.f15 || 0}</em></b><b>30分内 <em>${lead.rec.f30 || 0}</em></b><b>当日合计 <em>${lead.rec.fa || 0}</em>（板块共 ${list.length} 只）</b></div>`
    : `<div class="ldw-cnt"><span>盘后补档：无首封时间，不统计 5/15/30 分跟风家数</span><b>板块共 <em>${list.length}</em> 只</b></div>`;
  const backLabel = x ? "返回个股详情" : "收起预览";
  const tie = tp.tie != null ? tp.tie > 1 : false;
  const rkTxt = tie ? `并列第${tp.rank || 1}` : `第${tp.rank || 1}`;
  const foot = hasFt
    ? `每行＝该股当天 ${unit}涨幅：<b>红线＝封在涨停，蓝线＝还在爬</b>，红线断回蓝线＝炸板；行越靠下＝首封越晚。`
    : `每行＝该股当天 ${unit}涨幅：<b>红线＝封在涨停，蓝线＝还在爬</b>，红线断回蓝线＝炸板；补档日按分时收盘首次触板先后排列，不代表真实首封顺序${has60 ? "（个别北交所股票按 60 分钟收盘补档，曲线为粗粒度插值）" : ""}。`;
  const note = hasFt
    ? `板块首封：<b>${esc(lead.name)}</b> ${esc(lead.rec.ft)}${lead.rec.b ? `（${lead.rec.b}板）` : ""}；梯队内按板数从高到低，同高度按首封时间排序。`
    : `这一天是盘后补档，没有披露首次封板时间，不评价带动性；分时走势已按收盘价补档（${has60 ? "多数为 5 分钟粒度，个别北交所股票为 60 分钟粒度" : "5 分钟粒度"}，非逐笔）。`;
  return `<div class="ldw ldb">
      <div class="ldb-hd">
        <span class="ldw-ttl">${dd.md} <em>${dd.wd}</em> · ${esc(name)}</span>
        <span class="ldw-chip bt">涨停 ${list.length} 只 · ${rkTxt}</span>
        <span class="ldw-chip">最高 ${maxB} 板</span>
        ${own ? `<span class="ldw-chip gold">本股所在板块</span>` : ""}
        <button type="button" class="ldb-back" onclick="ldCloseBoard()">← ${backLabel}</button>
      </div>
      <div class="ldb-sec">
        <div class="ldb-sh"><b>涨停梯队</b><span>按连板高度分组 · 同高度按首封先后</span></div>
        <div class="ldb-ladder">${ladderHTML}</div>
      </div>
      <div class="ldb-sec">
        <div class="ldb-sh"><b>分时联动预览</b><span>当日分时接力 · ${order}（每行＝该股当天 ${unit}涨幅，顶到行顶＝涨停${gran}）</span><span class="ldr-k"><i class="k-on"></i>封在涨停</span><span class="ldr-k"><i class="k-off"></i>还在爬</span></div>
        <div class="ldr-chart">
          <div class="ldr-rows">${rows.join("") || `<div class="ldb-empty">当天没有可画的分时序列</div>`}</div>
          <div class="ldr-ax"><div class="nm"></div><div class="ax">${ticks}</div><div class="rt"></div></div>
        </div>
        ${cnt}
        <div class="ldw-note">${note}<br>${foot}${skip ? `（另有 ${skip} 只没有分时数据，未画出）` : ""}</div>
      </div>
    </div>`;
}

async function ldRenderBoard(i, k) {
  const det = $("ldxDetail");
  if (!det || !LDX) return;
  const d = LDX.win[i];
  if (!d) return;
  const top3 = (((LEDGER && LEDGER.top3) || window.__TOP3__ || {})[d] || []).slice(0, 3);
  const tp = top3[k];
  if (!tp) return;
  const name = tp.name;
  const seq = ++LD_RSEQ;
  det.innerHTML = `<div class="ld-loading">正在加载 ${ldMd(d)} 「${esc(name)}」涨停梯队与分时联动…</div>`;
  let data = null;
  try { data = await ldIntraday(d); } catch (e) { data = null; }
  if (seq !== LD_RSEQ || !LDX || LDX.sel !== i || LDX.board !== name) return;
  det.innerHTML = ldBoardHTML(d, name, tp, data);
}

async function ldRenderDetail(i) {
  const det = $("ldxDetail");
  if (!det || !LDX) return;
  const x = LDX.byD[LDX.win[i]];
  if (!x) return;
  const seq = ++LD_RSEQ;
  if (!LEDGER) { LDX.relay = false; det.innerHTML = ldWaterfallHTML(x, LDX); return; }
  if (LDX.view === "fall" && LDX.relay) { det.innerHTML = ldWaterfallHTML(x, LDX); return; }
  const cached = LD_INTRADAY[x.d] || (window.__INTRADAY__ && window.__INTRADAY__[x.d]);
  if (!cached) det.innerHTML = `<div class="ld-loading">正在加载 ${ldMd(x.d)} 当日分时…</div>`;
  let data = null;
  try { data = await ldIntraday(x.d); } catch (e) { data = null; }
  if (seq !== LD_RSEQ || !LDX || LDX.sel !== i) return;
  const selfArr = data && data.stocks && data.stocks[LDX.code] && data.stocks[LDX.code].p;
  if (!selfArr || selfArr.length < 60) { LDX.relay = false; det.innerHTML = ldWaterfallHTML(x, LDX); return; }
  LDX.relay = true;
  if (LDX.view === "fall") { det.innerHTML = ldWaterfallHTML(x, LDX); return; }
  const hasFt = !!x.ft && !isNaN(ldClockMin(x.ft));
  det.innerHTML = ldRelayHTML(x, LDX, data, hasFt);
}

function ldSwitchView() {
  if (!LDX || LDX.sel == null) return;
  LDX.view = (LDX.view === "relay") ? "fall" : "relay";
  ldRenderDetail(LDX.sel);
}

async function openStock(code, name, anchorDate) {
  const mask = $("stkMask");
  if (!mask) return;
  const code6 = (String(code || "").match(/\d{6}/) || [""])[0];
  $("stkName").textContent = name || code6 || "个股";
  $("stkCode").textContent = code6;
  $("stkBody").innerHTML = `<div class="ld-loading">正在加载连板履历…</div>`;
  LDX = null;
  mask.hidden = false;
  document.body.classList.add("stk-on");
  const seq = ++LD_OPEN_SEQ;
  let ld;
  try {
    ld = await loadLedger();
    // 只有当前页面的收盘快照确实比台账新时才强制重拉；盘前/盘中占位日期不再误触发二次全量下载
    const closed = state.snap && state.snap.postmarket && state.snap.postmarket.status === "closed";
    if (closed && state.date && (!ld.asof || ld.asof < state.date)) ld = await loadLedger(true);
  } catch (e) {
    $("stkBody").innerHTML = `<div class="ld-loading">连板台账加载失败：${esc(e.message)}</div>`;
    return;
  }
  if (seq !== LD_OPEN_SEQ) return;
  let s = (ld.stocks || {})[code6];
  if (!s && name) for (const v of Object.values(ld.stocks || {})) if (v.name === name) { s = v; break; }
  if (!s) {
    $("stkBody").innerHTML = `<div class="ld-loading">近 ${(ld.dates || []).length} 个交易日（${(ld.dates || [])[0] || ""} ~ ${(ld.dates || []).slice(-1)[0] || ""}）没有「${esc(name || code6)}」的涨停记录。</div>`;
    return;
  }
  $("stkName").textContent = s.name || name || code6;
  $("stkCode").textContent = code6;
  LDX = null;
  // 锚点＝点开弹窗时所在的看板日期；直链打开时可用 ?d= 指定某一天（?stk=000573&d=2026-12-22）
  let anchor = anchorDate || state.date || "";
  if (!anchorDate) {
    try { const want = new URLSearchParams(location.search).get("d"); if (want) anchor = want; } catch (e) {}
  }
  const view = ldLadderRender(s, ld.dates || [], code6);
  $("stkBody").innerHTML = view.html;
  $("stkBody").scrollTop = 0;
  const sel = ldPickSel(anchor);
  LDX.home = sel;
  ldSelectDay(sel);
  requestAnimationFrame(() => { if (LDX) ldCenterCol(sel, false); });
}

function closeStock() {
  const mask = $("stkMask");
  if (!mask || mask.hidden) return;
  mask.hidden = true;
  document.body.classList.remove("stk-on");
  LDX = null;
  LD_OPEN_SEQ++;
}

async function fillLedgerList() {
  if (LD_FILLED) return;
  const dl = $("ledgerList");
  if (!dl) return;
  const ld = await loadLedger();
  dl.innerHTML = Object.entries(ld.stocks || {})
    .sort((a, b) => (b[1].days || []).length - (a[1].days || []).length)
    .map(([c, s]) => `<option value="${esc(s.name)}">${c} · ${(s.days || []).length}次涨停</option>`).join("");
  LD_FILLED = true;
}

async function ledgerSearchGo() {
  const inp = $("ledgerQ"), msg = $("ledgerMsg");
  if (!inp) return;
  const q = (inp.value || "").trim();
  if (!q) { inp.focus(); return; }
  msg.textContent = "";
  let ld;
  try { ld = await loadLedger(); } catch (e) { msg.textContent = "台账加载失败：" + e.message; return; }
  const stocks = ld.stocks || {};
  const m6 = (q.match(/\d{6}/) || [])[0];
  let hit = m6 && stocks[m6] ? m6 : "";
  if (!hit) {
    const ql = q.toLowerCase();
    for (const [c, s] of Object.entries(stocks)) if (String(s.name || "").toLowerCase() === ql) { hit = c; break; }
  }
  if (!hit) {
    let best = "", bn = -1;
    for (const [c, s] of Object.entries(stocks)) {
      if (String(s.name || "").includes(q) || c.includes(q)) {
        const n = (s.days || []).length;
        if (n > bn) { best = c; bn = n; }
      }
    }
    hit = best;
  }
  if (!hit) { msg.textContent = `没有找到「${q}」的涨停记录`; return; }
  openStock(hit, stocks[hit].name, state.date);
}

/* ================= 复盘 ================= */

function renderTags() {
  if (!$("tagChips")) return;
  $("tagChips").innerHTML = TAGS.map(
    (t) => `<span class="chip ${state.tags.has(t) ? "on" : ""}" data-t="${t}">${t}</span>`
  ).join("");
  $("tagChips").querySelectorAll(".chip").forEach((c) =>
    c.addEventListener("click", () => {
      const t = c.dataset.t;
      state.tags.has(t) ? state.tags.delete(t) : state.tags.add(t);
      renderTags();
    })
  );
}

function fillReview(j) {
  if (!$("jScore")) return;
  state.review = j;
  state.tags = new Set(j.tags || []);
  $("jScore").value = j.score || 5;
  $("jScoreVal").textContent = j.score || 5;
  $("jTrades").value = j.trades || "";
  $("jPnl").value = j.pnl || "";
  $("jReview").value = j.review || "";
  $("jPlan").value = j.plan || "";
  renderTags();
}

async function loadReview(date, preset) {
  const j = preset || (await jget(`/api/journal/${date}`));
  fillReview(j);
  const { items } = await jget("/api/journal");
  if (!$("jHist")) return;
  $("jHist").innerHTML = items.length
    ? items
        .map(
          (it) => `<div class="j-item" data-d="${it.date}">
            <div class="hd"><span class="num">${it.date}</span><span>自评 ${it.score}/10 ${it.pnl ? "· " + esc(it.pnl) : ""}</span></div>
            <div class="ml">${esc((it.trades || it.plan || "（空）").slice(0, 80))}</div>
          </div>`
        )
        .join("")
    : `<div class="empty">还没有记录。写下今天的操作，明天才有对照。</div>`;
  $("jHist").querySelectorAll(".j-item").forEach((el) =>
    el.addEventListener("click", async () => {
      $("dateSel").value = el.dataset.d;
      await switchDate(el.dataset.d).catch(showErr);
    })
  );
}

async function saveReview() {
  if (OFFLINE) return;
  const body = {
    date: state.date,
    score: Number($("jScore").value),
    trades: $("jTrades").value.trim(),
    pnl: $("jPnl").value.trim(),
    review: $("jReview").value.trim(),
    plan: $("jPlan").value.trim(),
    tags: [...state.tags],
  };
  await jget(`/api/journal/${state.date}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const tip = $("savedTip");
  tip.classList.add("on");
  setTimeout(() => tip.classList.remove("on"), 1600);
  await loadReview(state.date);
}

/* ================= 盘中监控 ================= */

let liveTimer = null;

async function renderLive() {
  try {
    const r = await fetch("/api/live");
    const d = await r.json();
    if (!d.ok) throw new Error(d.error || "接口不可用");
    const parts = d.indices.map(
      (i) => `<div class="ls-item">${esc(i.name)}<b class="${cls(i.chg)} num">${i.price?.toFixed(2) ?? "-"}</b>
        <span class="num ${cls(i.chg)}" style="font-size:11px">${fmtPct(i.chg)}</span></div>`
    );
    const b = d.breadth || d.breadth_sh || {};
    if (b.up != null)
      parts.push(
        `<div class="ls-item">全市场 涨<b class="up-t">${b.up}</b>跌<b class="down-t">${b.down}</b>涨停<b class="up-t">${b.limit_up}</b>跌停<b class="down-t">${b.limit_down ?? "—"}</b></div>`
      );
    $("liveItems").innerHTML = parts.join("");
    $("liveTime").textContent = d.time ? `快照 ${d.time}` : "";
  } catch (e) {
    const msg = /密钥|配额|quota/i.test(e.message)
      ? "行情接口不可用（密钥或用量配额），盘中监控暂不可用（收盘复盘数据不受影响）"
      : e.message;
    $("liveItems").innerHTML = `<div class="ls-item" style="color:#ffb020">${esc(msg)}</div>`;
    $("liveTime").textContent = "";
  }
}

function toggleLive(on) {
  $("liveStrip").hidden = !on;
  if (on) {
    renderLive();
    liveTimer = setInterval(renderLive, 30000);
  } else if (liveTimer) {
    clearInterval(liveTimer);
    liveTimer = null;
  }
}

/* ================= 渲染总控 ================= */

/* 盘前态：当日尚未开盘，盘中/盘后数据不存在。
   按卡片统一覆盖占位（用 CSS 隐藏内容，不删 DOM —— 切回收盘快照时必须可逆）。 */
function clearPendingPhase() {
  document.querySelectorAll(".card.is-pending").forEach((c) => c.classList.remove("is-pending"));
  document.querySelectorAll(".phase-pending").forEach((e) => e.remove());
}

function renderPendingPhase(s) {
  clearPendingPhase();
  const pre = "尚未开盘 · 09:30 后点「刷新数据」补齐盘中数据";
  const post = "尚未收盘 · 15:00 后点「刷新数据」补齐盘后复盘";
  document.querySelectorAll(".card[data-pending]").forEach((card) => {
    const txt = card.dataset.pending === "intra" ? pre : post;
    card.classList.add("is-pending");
    card.insertAdjacentHTML("beforeend",
      `<div class="phase-pending"><span class="pp-ico">◷</span>${esc(txt)}</div>`);
  });
  // 盘前态必须把盘后各表清空：不清的话切到次日时，页面上会残留上一交易日的表格内容，
  // 看起来像「数据丢失 / 日期串了」。
  ["rgCards", "poolBody"].forEach((id) => {
    const el = $(id);
    if (el) el.innerHTML = (id === "rgCards") ? `<div class="empty">待收盘后生成</div>` : `<tr><td class="empty" colspan="11">待收盘后生成</td></tr>`;
  });
  ["poolFilters", "cont", "ladder", "thsGroups"].forEach((id) => {
    const el = $(id);
    if (el) el.innerHTML = "";
  });

  // 这些字段在盘前态留空，但仍填上明确文案，避免卡片被清空后残留旧值（离线页同源）
  $("idxHint").textContent = "盘前不展示实时指数";
  $("breadthScope").textContent = "尚未开盘";
  $("poolHint").textContent = "待收盘后生成";
  const qtip = $("poolQTip");
  if (qtip) qtip.hidden = true;
}

function showErr(e) {
  const el = $("postNotice");
  if (el) {
    el.hidden = false;
    el.textContent = `⚠ ${e && e.message ? e.message : e}`;
  }
  console.error(e);
}

/* 历史盘后补档：只有涨停简图数据（10-08~10-29），没有盘前/盘中/分时。
   切到这类日期时隐藏 01/02 段，盘后只展示简图口径能给出的内容。 */
let BRIEF_TITLES = null;
function briefOnlyUI(on) {
  if (!document.getElementById("briefOnlyStyle")) {
    const st = document.createElement("style");
    st.id = "briefOnlyStyle";
    st.textContent = "body.brief-only #pre,body.brief-only #intra{display:none!important}" +
      "body.brief-only #timeline a[data-sec='pre'],body.brief-only #timeline a[data-sec='intra']{display:none!important}";
    document.head.appendChild(st);
  }
  document.body.classList.toggle("brief-only", on);
  const specs = [
    [$("recap"), '盘后摘要 <span class="hint">仅含涨停简图 · 指数为收盘涨跌</span>'],
    [$("poolFilters"), '涨停池明细 <span class="hint">板数 / 末封 / 涨停原因取自同花顺涨停简图</span>'],
    [$("cont"), '涨停题材跟踪 <span class="hint">基于相邻交易日简图题材对比</span>'],
  ];
  if (!BRIEF_TITLES) {
    BRIEF_TITLES = specs.map(([el, briefHtml]) => {
      const card = el && el.closest ? el.closest(".card") : null;
      const h = card ? card.querySelector("h3") : null;
      return h ? { h, orig: h.innerHTML, brief: briefHtml } : null;
    }).filter(Boolean);
  }
  BRIEF_TITLES.forEach((x) => { x.h.innerHTML = on ? x.brief : x.orig; });
  const gcard = $("rgCards") && $("rgCards").closest ? $("rgCards").closest(".card") : null;
  if (gcard) gcard.style.display = on ? "none" : "";
}

function renderBriefToday(s) {
  const el = $("cont");
  if (!el) return;
  el.onclick = null;
  el.onkeydown = null;
  const pool = (s.intraday && s.intraday.limit_pool) || [];
  const groups = new Map();
  pool.forEach((x) => {
    const k = x.brief_group || x.cat || "其他";
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(x);
  });
  const rows = [...groups.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([k, xs]) => {
      const mx = Math.max(...xs.map((x) => x.boards || 1));
      const names = xs.slice().sort((a, b) => (b.boards || 1) - (a.boards || 1)).slice(0, 5).map((x) => esc(x.name)).join("、")
        + (xs.length > 5 ? " 等" : "");
      return `<div class="zt-lrow" style="cursor:default"><span class="zt-cat">${esc(k)}</span>
        <span class="zt-num">今 <b class="num">${xs.length}</b>只·${mx}板</span>
        <span style="margin-left:auto;color:#8796ad;font-size:12px">${names}</span></div>`;
    }).join("");
  el.innerHTML = `<div class="zt-top"><b class="num">${groups.size}</b>
      <span>个涨停题材 · 首个补档日没有前一日涨停池，不做昨日→今日跟踪</span><em>${esc(s.date)}</em></div>
    <div class="zt-list">${rows}</div>`;
}

function renderBriefOnly(s) {
  const it = s.intraday || {};
  const st = it.ladder_stats || { count: 0, max_boards: 0, ladder: {}, above2: 0 };
  const pool = it.limit_pool || [];
  const idx = (it.indices || []).map((i) =>
    `<span style="display:inline-block;white-space:nowrap;margin:2px 12px 2px 0">${esc(i.name)} <b class="${cls(i.chg)}">${Number(i.price).toFixed(2)} ${fmtPct(i.chg)}</b></span>`).join("")
    || "— 未补指数收盘";
  const lk = Object.keys(st.ladder || {}).map(Number).sort((a, b) => a - b);
  const ladderTxt = lk.map((k) => `${k}板 ${st.ladder[k]}`).join(" · ") || "—";
  const gm = new Map();
  pool.forEach((x) => { const k = x.brief_group || x.cat || "未分类"; gm.set(k, (gm.get(k) || 0) + 1); });
  const groupTxt = [...gm.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${esc(k)} ${n}`).join(" · ") || "—";
  const rows = [
    ["指数收盘", idx],
    ["涨停家数", `<b>${st.count}</b> 家`],
    ["最高板", `<b class="up-t">${st.max_boards}</b> 板`],
    ["连板分布", ladderTxt],
    ["涨停题材", groupTxt],
    ["数据口径", "同花顺 A 股涨停复盘简图 · 盘后补档"],
  ];
  $("recap").innerHTML = rows.map(([k, v]) => `<div class="rc"><div class="k">${k}</div><div class="v">${v}</div></div>`).join("");
  $("recapVerdict").innerHTML = "<b>说明：</b>历史盘后补档只有涨停简图数据，不含涨跌家数、成交额、封板率、炸板等行情指标，不做强弱定性。";
  renderPool(s);
  if (it.zt_track) renderZtTrack(it.zt_track);
  else renderBriefToday(s);
}

function renderAll(s) {
  state.snap = s;
  // 赚钱效应：有数据才显示（盘前、历史补档、盘中快照缺字段时自动隐藏）；封板质量已并入涨停池明细表
  renderYestCard(s);
  const isBrief = !!s.brief_only;
  briefOnlyUI(isBrief);
  const isPre = s.phase === "premarket";
  const d = new Date(s.date);
  const wd = ["日", "一", "二", "三", "四", "五", "六"][d.getDay()];
  $("dateLabel").textContent = `${s.date} 周${wd}`;

  const badge = $("phaseBadge");
  if (isBrief) {
    badge.textContent = "盘后补档";
    badge.className = "badge closed";
  } else if (isPre) {
    badge.textContent = "盘前 · 未开盘";
    badge.className = "badge pre";
  } else if (s.postmarket && s.postmarket.status === "pending") {
    badge.textContent = "盘中 · 未收盘";
    badge.className = "badge";
  } else {
    badge.textContent = "已收盘";
    badge.className = "badge closed";
  }

  if (isBrief) {
    clearPendingPhase();
    $("preMeta").textContent = "历史盘后补档 · 无盘前数据";
    $("intraMeta").textContent = "历史盘后补档 · 无盘中分时";
    $("postMeta").textContent = `盘后补档：${s.date}`;
    const strip = $("postNotice");
    strip.hidden = false;
    strip.textContent = "📌 历史盘后补档：只含同花顺涨停简图数据（涨停池、连板、题材、指数收盘）；盘前、盘中分时、涨跌家数、成交额、封板率、炸板与异动未补。";
    renderBriefOnly(s);
    $("foot").innerHTML = `数据源：${esc(s.source)} · 生成于 ${esc(s.as_of)}${OFFLINE ? " · 离线单文件" : ""}<br>
      口径：历史盘后补档只含同花顺 A 股涨停复盘简图公开的涨停池、连板数、题材与指数收盘；涨停池「未封」与「涨停原因」取自简图，未披露首次封板时间。<br>
      该日不含盘前消息、盘中分时、全市场涨跌家数、成交额、封板率、炸板与异动，不做强弱定性，不构成投资建议。`;
    return;
  }

  const usClosed = usClosedInfo(s.date);
  state.usClosed = usClosed;
  $("preMeta").textContent = usClosed
    ? `美股休市`
    : `隔夜数据：${(s.premarket.prev || {}).date || "—"} 美股 / 今日盘前消息`;
  // 盘前段数据的真实归属日：外盘实际取到的交易日，与快照 date 一并显示，
  // 便于一眼确认「切日期后盘前确实换了数据」而不是缓存了旧页面。
  const extDay = ((s.premarket.external || [])[0] || {}).date || "";
  if (extDay && !usClosed) $("preMeta").textContent += `　·　隔夜归属 ${extDay}`;
  $("intraMeta").textContent = isPre ? "尚未开盘" : `快照：${s.intraday.as_of || s.as_of}`;
  $("postMeta").textContent = isPre ? "尚未收盘" : (s.postmarket.status === "pending" ? "待收盘" : `复盘：${s.date}`);

  // 美股短线题材：明确「隔夜是哪一天收盘」+ 复盘日 + 快照时间，避免隔夜数据看起来没有时间戳
  const usDay = (s.premarket.prev || {}).date || (s.premarket.external || [])[0]?.date || "";
  // 老快照 as_of 格式不统一（有的只有日期），用正则取 HH:MM 才不会切出 "2026-" 这种残缺片段
  const snapTime = (/(\d{1,2}:\d{2})/.exec(s.as_of || "") || /(\d{1,2}:\d{2})/.exec(s.intraday.as_of || "") || [])[1] || "";
  $("usAsOf").textContent = usClosed
    ? `隔夜 ${usClosed.md || usClosed.date} 美股休市（${usClosed.name}）　→　${s.date} 盘前　·　快照 ${snapTime}`
    : (usDay
      ? `隔夜 ${usDay} 美股收盘　→　${s.date} 盘前　·　快照 ${snapTime}`
      : `数据时间：${s.date || "—"}　·　快照 ${snapTime || "—"}`);

  renderExternal(s.premarket.external, usClosed);
  renderUsMood(s.premarket.us_mood, usClosed);
  renderUsSectors(s.premarket.us_sectors || [], s.premarket.us_theme_no_proxy || [],
    s.premarket.us_theme_pending || [], (s.premarket.us_boards && s.premarket.us_boards.length ? s.premarket.us_boards : usBoardsFromEtf(s.premarket)), s.premarket.us_boards_skip || [], usClosed);
  // 当日资讯（财联社等）卡片已按用户要求下线，数据仍留在快照里备查
  renderDouyin(state.douyin, s.date);
  renderNotices(s.premarket.notices, s.postmarket && s.postmarket.hot_stocks && s.postmarket.hot_stocks.list, s.premarket.prev_ladder, s.premarket.notices_window);

  const strip = $("postNotice");
  if (isPre) {
    strip.hidden = false;
    strip.textContent = `⚠ ${s.date} 尚未开盘：盘前段为隔夜真实数据，盘中 / 盘后待开盘、收盘后点「刷新数据」依次补齐。`;
  } else if (s.postmarket.status === "pending") {
    strip.hidden = false;
    strip.textContent = `⚠ ${s.postmarket.as_of} —— 下方盘后数据为盘中口径，收盘后点「刷新数据」即可补齐。`;
  } else {
    strip.hidden = true;
  }

  if (isPre) {
    renderPendingPhase(s);
  } else {
    clearPendingPhase();
    renderIndices(s.intraday.indices, s.intraday.as_of);
    renderBreadth(s.intraday.breadth, s.intraday.turnover, s.intraday.sentiment, s.premarket.prev);
    renderLadder(s.intraday.ladder_stats, s.intraday.broken);
    if (s.intraday && s.intraday.zt_panel) renderThemeRow(s.intraday.zt_panel);
    else renderThemes(s.intraday.themes);
    renderThemesThs(s.intraday.themes_ths);
    renderThsReview(s.intraday.ths_review);
    renderRecap(s);
    if (s.intraday && s.intraday.zt_track) renderZtTrack(s.intraday.zt_track);
    else renderContinuity(s.derived);
    renderRegime((s.postmarket || {}).overheat);
    renderPool(s);
  }

  restartLive(s);

  $("foot").innerHTML = `数据源：${esc(s.source)} · 生成于 ${esc(s.as_of)}${OFFLINE ? " · 离线单文件" : ""}<br>
    口径：数据来自通达信 MCP；涨跌家数取全市场（沪深京，上证+深证+北证50 家数相加），封板率 = 封住 / 曾涨停，含 ST 与 20cm；
    行业板块为通达信二级行业（100 个），概念板块为通达信概念（88xxxx）。<br>
    情绪温度是个人经验模型（权重见 tools/analysis.py），仅用于复盘记录，不构成投资建议。`;
}

async function switchDate(date) {
  // 带时间戳：部分手机浏览器 / 微信内嵌浏览器会对同 URL 的 JSON 走磁盘缓存，
  // 表现就是切了日期盘前还是上一份。服务端忽略未知参数。
  const s = await jget(`/api/snapshot?date=${date}&_t=${Date.now()}`);
  // 兜底校验：拿到的不是这一天的数据就别悄悄渲染，宁可报错
  if (s && s.date && s.date !== date) {
    throw new Error(`取到的是 ${s.date} 的数据，不是 ${date}。请强制刷新页面（清缓存）后重试。`);
  }
  state.date = date;
  // 把日期写进 URL：否则盘中「自动切到最新一天」的重载，会把用户手动选的历史日期 2 秒后弹回今天
  try {
    const u = new URL(location.href);
    const d = new Date();
    const td = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    if (date && date !== td) u.searchParams.set("date", date);
    else u.searchParams.delete("date");
    history.replaceState(null, "", u);
  } catch (e) {}
  renderAll(s);
  const hist = await jget("/api/history?limit=30");
  state.hist = hist;
  renderTrend(hist, date);
  const curJ = await jget(`/api/journal/${date}`);

  // 「昨日计划 → 今日执行」：看的是 date 的前一个交易日（升序列表里 date 的再前一个）
  const asc = [...state.dates].sort();
  const i = asc.indexOf(date);
  const prevD = i > 0 ? asc[i - 1] : "";
  const prevJ = prevD
    ? OFFLINE
      ? (window.__JOURNALS__ || []).find((x) => x.date === prevD) || null
      : await jget(`/api/journal/${prevD}`)
    : null;
  renderPlanCmp(prevJ, curJ, prevD);
  await loadReview(date, curJ);
  syncPager();
}

/* 前一日 / 后一日：在升序日期表里移动；到边界就禁用按钮而不是循环，
   避免把「看历史」误操作成跳到最新一天 */
function stepDate(off) {
  const asc = [...state.dates].sort();
  const i = asc.indexOf(state.date);
  const j = i + off;
  if (i < 0 || j < 0 || j >= asc.length) return;
  $("dateSel").value = asc[j];
  switchDate(asc[j]).catch(showErr);
}

function syncPager() {
  const asc = [...state.dates].sort();
  const i = asc.indexOf(state.date);
  $("btnPrev").disabled = i <= 0;
  $("btnNext").disabled = i < 0 || i >= asc.length - 1;
}

// 吸顶区（日期栏 + 页签）实测高度 → 写入 --stickh，锚点跳转的 scroll-margin-top 与滚动侦测都用它
function stickH() {
  const el = $("stickytop");
  return el ? Math.round(el.getBoundingClientRect().height) : 0;
}
function syncStickH() {
  const h = stickH();
  if (h) document.documentElement.style.setProperty("--stickh", h + "px");
}

function initScrollSpy() {
  const links = [...document.querySelectorAll("#timeline a")];
  const secs = ["pre", "intra", "post"].map((id) => $(id));
  syncStickH();
  const topOff = (stickH() || 90) + 14;
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) {
          links.forEach((l) => l.classList.toggle("on", l.dataset.sec === e.target.id));
        }
      });
    },
    { rootMargin: `-${topOff}px 0px -60% 0px`, threshold: 0 }
  );
  secs.forEach((s) => s && io.observe(s));
  links.forEach((l) => l.addEventListener("click", () => links.forEach((x) => x.classList.remove("on"))));
  addEventListener("resize", syncStickH);
}

async function init() {
  if ($("jScore")) $("jScore").addEventListener("input", (e) => ($("jScoreVal").textContent = e.target.value));
  if ($("btnSave")) $("btnSave").addEventListener("click", saveReview);

  // 个股连板履历：弹窗开关 + 搜索框 + 点股票名（.stk-link，事件委托，覆盖全页）
  if ($("stkMask")) {
    $("stkClose").addEventListener("click", closeStock);
    const ttl = document.querySelector(".stk-ttl");
    if (ttl) {
      ttl.setAttribute("role", "button");
      ttl.setAttribute("tabindex", "0");
      ttl.title = "点击回到打开弹窗时的日期";
      ttl.addEventListener("click", ldResetToStock);
      ttl.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); ldResetToStock(); }
      });
    }
    $("stkMask").addEventListener("click", (e) => { if (e.target === $("stkMask")) closeStock(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeStock(); });
  }
  if ($("ledgerGo")) $("ledgerGo").addEventListener("click", () => ledgerSearchGo());
  if ($("ledgerQ")) {
    $("ledgerQ").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); ledgerSearchGo(); } });
    $("ledgerQ").addEventListener("focus", () => fillLedgerList().catch(() => {}));
  }
  document.addEventListener("click", (e) => {
    const t = e.target.closest ? e.target.closest(".stk-link") : null;
    if (t) { e.preventDefault(); openStock(t.getAttribute("data-code"), t.getAttribute("data-name"), state.date); }
  });
  $("btnExport").addEventListener("click", () => {
    if (OFFLINE) window.print();
    else window.open(`/api/export/${state.date}`, "_blank");
  });
  $("btnLive").addEventListener("click", () => toggleLive($("liveStrip").hidden));
  $("liveClose").addEventListener("click", () => toggleLive(false));

  if (OFFLINE) {
    ["btnLive", "btnRefresh", "btnSave"].forEach((id) => { if ($(id)) $(id).style.display = "none"; });
    // 离线页（导出的单文件）里导出按钮既是「打印 / 存 PDF」又无处可去，直接移除
    $("btnExport").remove();
    document.querySelectorAll(".field textarea, .field input, #jScore").forEach((el) => (el.disabled = true));
  }

  $("btnPrev").addEventListener("click", () => stepDate(-1));
  $("btnNext").addEventListener("click", () => stepDate(1));

  const { dates } = await jget("/api/dates");
  state.dates = dates;
  $("dateSel").innerHTML = dates.map((d) => `<option value="${d}">${d}</option>`).join("");
  $("dateSel").addEventListener("change", (e) => switchDate(e.target.value).catch(showErr));
  // 博主视频索引：一次拉全量，切日时按 trade_date 过滤
  state.douyin = await jget("/api/douyin").catch(() => null);

  // 支持 ?date=YYYY-MM-DD 直达某天（手机上从聊天记录/书签点进来时很常用）；
  // 日期不在内联范围时回退到最新一天。
  const want = new URLSearchParams(location.search).get("date");
  // 默认停在「今天」：只要当天有快照（盘前 / 盘中 / 已收盘都算），就默认选中今天，
  // 免得用户在交易日里总要先手动下拉一次；今天没有快照（非交易日、数据未生成）才回退到
  // 最近一个「已收盘」的交易日。
  const snapsAll = offlineSnaps();
  const d0 = new Date();
  const TODAY = `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, "0")}-${String(d0.getDate()).padStart(2, "0")}`;
  const lastClosed = dates.find((d) => (snapsAll[d] || {}).postmarket?.status === "closed");
  const startDate = want && dates.includes(want) ? want
    : (dates.includes(TODAY) ? TODAY : (lastClosed || dates[0]));
  $("dateSel").value = startDate;
  await switchDate(startDate);
  initScrollSpy();
  // 直达某只个股的连板履历：?stk=002045（或带名称）
  const stkWant = new URLSearchParams(location.search).get("stk");
  if (stkWant) openStock(stkWant, "");
  else {
    // 空闲时预热台账 + 最近收盘日的分时：用户点股票前已进内存/缓存，弹窗不用再等大 JSON
    const warm = () => {
      loadLedger()
        .then(() => { if (lastClosed) return ldIntraday(lastClosed).catch(() => {}); })
        .catch(() => {});
    };
    if (window.requestIdleCallback) requestIdleCallback(warm, { timeout: 2500 });
    else setTimeout(warm, 1200);
  }

  $("btnRefresh").addEventListener("click", async () => {
    const btn = $("btnRefresh");
    btn.disabled = true;
    btn.textContent = "抓取中…";
    try {
      const r = await fetch(`/api/refresh?date=${state.date}`, { method: "POST" });
      const j = await r.json();
      if (!j.ok) throw new Error(j.stderr || j.stdout || "刷新失败");
      const { dates } = await jget("/api/dates");
      state.dates = dates;
      $("dateSel").innerHTML = dates.map((d) => `<option value="${d}">${d}</option>`).join("");
      $("dateSel").value = dates[0];
      await switchDate(dates[0]);
      syncPager();
    } catch (e) {
      alert("刷新失败：\n" + e.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "刷新数据";
    }
  });
}

init().catch((e) => {
  document.body.insertAdjacentHTML(
    "beforeend",
    `<div class="card" style="color:#ff4d5e">初始化失败：${esc(e.message)}</div>`
  );
});

/* ================= 盘中实时层 =================
   离线单文件没有后端，所以盘中页自己直连公开行情：
   · 指数 / 涨停股现价：腾讯 qt.gtimg.cn（带 CORS，GBK 需 TextDecoder）
   · 涨停 / 炸板 / 跌停家数：东财 push2ex 三池 tc 计数
   只做「显示层」实时：题材归类、情绪模型、公告仍由服务端 10 分钟一次的快照负责。
*/
const LIVE_IDX = [["sh000001", "上证指数"], ["sz399001", "深证成指"], ["sz399006", "创业板指"],
  ["sh000688", "科创50"], ["bj899050", "北证50"]];
let LIVE_TIMER = null, LIVE_BUILD_TIMER = null, LIVE_WAKE_TIMER = null;
/* 上游（腾讯/东财）本身约 3 秒一档，再快只是重复读同一档；连续失败时自动退到 15 秒，恢复后再收回 3 秒 */
const LIVE_BASE_MS = 3000, LIVE_SLOW_MS = 15000;
let LIVE_FAIL = 0;
function armLive() {
  if (LIVE_TIMER) clearInterval(LIVE_TIMER);
  LIVE_TIMER = setInterval(liveTick, LIVE_FAIL >= 3 ? LIVE_SLOW_MS : LIVE_BASE_MS);
}

/* 休市时每 30 秒看一眼：一到开盘时间就自动接上实时层（页面整夜开着也不用手动刷） */
function scheduleLiveWake() {
  if (LIVE_WAKE_TIMER) return;
  LIVE_WAKE_TIMER = setInterval(() => {
    if (!liveMarketOpen() || !window.__OFFLINE__) return;
    const s = state.snap;
    if (!s || !s.intraday) return;
    clearInterval(LIVE_WAKE_TIMER); LIVE_WAKE_TIMER = null;
    restartLive(s);
  }, 30000);
}

function liveMarketOpen(now = new Date()) {
  const wd = now.getDay();
  if (wd === 0 || wd === 6) return false;
  const m = now.getHours() * 60 + now.getMinutes();
  return (m >= 570 && m <= 690) || (m >= 780 && m <= 900);   // 9:30–11:30 / 13:00–15:00
}

function qtKey(code) {
  const c = String(code || "").toUpperCase();
  const n = c.split(".")[0];
  if (!n) return "";
  if (c.endsWith(".BJ") || /^(8|4|92)/.test(n)) return "bj" + n;
  return (/^(6|5|9)/.test(n) ? "sh" : "sz") + n;
}

async function qtQuotes(codes) {
  const out = {};
  for (let i = 0; i < codes.length; i += 40) {
    const chunk = codes.slice(i, i + 40);
    try {
      const r = await fetch("https://qt.gtimg.cn/q=" + chunk.join(",") + "&_=" + Date.now(), { cache: "no-store" });
      const txt = new TextDecoder("gbk").decode(await r.arrayBuffer());
      txt.split(";").forEach((line) => {
        const m = line.match(/v_([a-z]{2}\d{6})="([^"]*)"/);
        if (!m) return;
        const f = m[2].split("~");
        out[m[1]] = { price: +f[3], chg: +f[32], limit: +f[47], time: f[30], amt: +f[37] };
      });
    } catch (e) { /* 限流/断网：保留静态快照，不报错打断阅读 */ }
  }
  return out;
}

async function livePoolCounts() {
  const d = new Date();
  const ds = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const eps = ["getTopicZTPool", "getTopicZBPool", "getTopicDTPool"];
  const vals = await Promise.all(eps.map(async (ep) => {
    try {
      const u = `https://push2ex.eastmoney.com/${ep}?ut=7eea3edcaed734bea9cbfc24409ed989&dpt=wz.ztzt&Pageindex=0&pagesize=1&sort=fbt%3Aasc&date=${ds}&_=${Date.now()}`;
      const j = await (await fetch(u, { cache: "no-store" })).json();
      return (j && j.data && typeof j.data.tc === "number") ? j.data.tc : null;
    } catch (e) { return null; }
  }));
  return { zt: vals[0], zb: vals[1], dt: vals[2] };
}

function ensureLiveBar() {
  const sec = document.getElementById("intra");
  if (!sec) return null;
  let el = document.getElementById("liveBar");
  if (!el) {
    el = document.createElement("div");
    el.id = "liveBar";
    el.className = "live-bar";
    const anchor = sec.querySelector(".phase-head") || sec.firstChild;
    if (anchor && anchor.nextSibling) sec.insertBefore(el, anchor.nextSibling);
    else sec.appendChild(el);
  }
  return el;
}

function paintLiveBar(q, cnt, tsTxt) {
  const el = ensureLiveBar();
  if (!el) return;
  const idx = LIVE_IDX.map(([code, name]) => {
    const v = q[code];
    return `<span class="lb-idx">${name} <b class="num">${v ? v.price.toFixed(2) : "—"}</b>` +
      (v ? `<em class="${cls(v.chg)}">${fmtPct(v.chg)}</em>` : "") + `</span>`;
  }).join("");
  const c = (v) => (typeof v === "number" ? v : "—");
  el.innerHTML = `<span class="lb-tag"><i></i>实时</span>${idx}` +
    `<span class="lb-cnt">涨停 <b class="num up-t">${c(cnt.zt)}</b> · 炸板 <b class="num">${c(cnt.zb)}</b> · 跌停 <b class="num down-t">${c(cnt.dt)}</b></span>` +
    `<span class="lb-time num">${esc(tsTxt)}</span>`;
}

function paintLiveRows(q) {
  document.querySelectorAll(".tg-d-r[data-code]").forEach((row) => {
    const key = qtKey(row.getAttribute("data-code"));
    const v = key ? q[key] : null;
    if (!v || !v.price) return;
    const broken = v.limit > 0 && v.price < v.limit - 0.011;
    row.classList.toggle("is-broken", broken);
    let px = row.querySelector(".lv-px");
    if (!px) {
      px = document.createElement("span");
      px.className = "lv-px num";
      row.appendChild(px);
    }
    px.innerHTML = `${v.price.toFixed(2)} <em class="${cls(v.chg)}">${fmtPct(v.chg)}</em>` +
      (broken ? ` <span class="ft lv-broke">炸板</span>` : "");
  });
}

async function liveTick() {
  if (!liveMarketOpen() || document.hidden) return;
  try {
    const codes = [];
    document.querySelectorAll(".tg-d-r[data-code]").forEach((r) => {
      const k = qtKey(r.getAttribute("data-code"));
      if (k) codes.push(k);
    });
    const [q, pools] = await Promise.all([qtQuotes([...new Set([...LIVE_IDX.map((x) => x[0]), ...codes])]), livePools()]);
    const cnt = { zt: pools.ztCount, zb: pools.zbCount, dt: pools.dtCount };
    const ts = new Date().toTimeString().slice(0, 8);
    paintLiveBar(q, cnt, ts);
    paintLiveRows(q);
    paintLiveIndices(q);
    liveTurnover(q);
    applyLiveStructure(pools, cnt);
    await liveSentiment(pools);
    if (Date.now() - LIVE_EM.ts > 10000) { LIVE_EM.ts = Date.now(); await liveConcepts(); }
    if (LIVE_FAIL) { LIVE_FAIL = 0; armLive(); }
  } catch (e) {
    /* 静默失败：断网/限流时保留快照；连续 3 次失败自动降到 15 秒，避免把接口打到封禁 */
    LIVE_FAIL += 1;
    if (LIVE_FAIL === 3) armLive();
  }
}


/* ===== 盘中全模块实时：指数 / 涨跌家数 / 成交额 / 情绪温度 / 概念板块涨跌幅 =====
   行情指数与个股走腾讯（qt.gtimg.cn），板块指数与全市场涨跌家数走东财（push2），两者都对本站域名放行 CORS。 */
const EM_API = "https://push2.eastmoney.com";
const EM_UT = "bd1d9ddb04089700cf9c27f6f7426281";
/* 同花顺概念名 → 东财板块名：对不上的用多板块均值近似，绝不拿不相干的板块顶替 */
const EM_ALIAS = {
  "家用电器": ["白色家电", "黑色家电", "厨房小家电", "个护小家电"],
  "国企改革": ["央国企改革"],
  "PEEK材料": ["PEEK材料概念"],
  "水利": ["水利建设"],
  "免税店": ["免税概念"],
  "算力/半导体产业链": ["半导体", "算力概念"],
  "电力/新能源": ["电力", "光伏概念"],
  "AI应用": ["AI应用"],
};
let LIVE_EM = { ts: 0, indBreadth: null, indTs: 0 };

function emCodes(name) {
  const C = window.__EMC__ || {}, c = C.c || {}, i = C.i || {};
  const n = String(name || "").trim();
  if (!n) return [];
  if (EM_ALIAS[n]) return EM_ALIAS[n].map((x) => c[x] || i[x]).filter(Boolean);
  if (c[n]) return [c[n]];
  if (i[n]) return [i[n]];
  const base = n.replace(/概念|行业|板块|指数/g, "");
  if (!base) return [];
  for (const pool of [c, i]) {
    const k = Object.keys(pool).find((x) => x.replace(/概念|行业|板块|指数/g, "") === base);
    if (k) return [pool[k]];
  }
  for (const pool of [c, i]) {
    let best = null;
    Object.keys(pool).forEach((k) => {
      if (k.includes(base) || base.includes(k)) { if (!best || k.length < best.length) best = k; }
    });
    if (best) return [pool[best]];
  }
  return [];
}

async function emQuotes(secids) {
  const out = {};
  for (let i = 0; i < secids.length; i += 40) {
    try {
      const u = `${EM_API}/api/qt/ulist.np/get?fltt=2&invt=2&fields=f12,f14,f3,f104,f105,f106` +
        `&secids=${secids.slice(i, i + 40).join(",")}&ut=${EM_UT}&_=${Date.now()}`;
      const j = await (await fetch(u, { cache: "no-store" })).json();
      (((j.data || {}).diff) || []).forEach((d) => {
        out[d.f12] = { code: d.f12, name: d.f14, chg: +d.f3, up: +d.f104, down: +d.f105, flat: +d.f106 };
      });
    } catch (e) { /* 限流时保留上一次值 */ }
  }
  return out;
}

/* 全市场涨跌家数：沪 + 深 + 北 三市相加，与快照口径一致 */
async function liveBreadth() {
  const S = state.snap;
  if (!S || !S.intraday) return null;
  const it = S.intraday;
  const q = await emQuotes(["1.000001", "0.399001", "0.899050"]);
  const list = ["000001", "399001", "899050"].map((k) => q[k]).filter(Boolean);
  if (!list.length) return null;
  const up = list.reduce((a, x) => a + (x.up || 0), 0);
  const down = list.reduce((a, x) => a + (x.down || 0), 0);
  const flat = list.reduce((a, x) => a + (x.flat || 0), 0);
  it.breadth = Object.assign({}, it.breadth, {
    up, down, flat, scope: "沪深京全市场（东财实时，随行情同步刷新）",
  });
  return it.breadth;
}

/* 行业广度：东财二级行业里上涨家数占比（每 3 分钟重取一次，与情绪模型里的「行业广度」同义） */
async function refreshIndBreadth() {
  let pos = 0, tot = 0;
  for (let pn = 1; pn <= 5; pn++) {
    try {
      const u = `${EM_API}/api/qt/clist/get?pn=${pn}&pz=100&po=1&np=1&fltt=2&invt=2&fid=f3` +
        `&fs=m:90+t:2&fields=f12,f14,f3&ut=${EM_UT}&_=${Date.now()}`;
      const j = await (await fetch(u, { cache: "no-store" })).json();
      const ds = ((j.data || {}).diff) || [];
      ds.forEach((d) => { tot += 1; if (+d.f3 > 0) pos += 1; });
    } catch (e) { return; }
  }
  if (tot) LIVE_EM.indBreadth = pos / tot;
  LIVE_EM.indTs = Date.now();
}

/* 情绪温度：与 tools/analysis.py 同一套权重（成交量项取固定 0.6），输入全部换成实时值 */
function liveSentScore(up, down, lu, ld, maxB, sector, vol) {
  const total = Math.max(1, up + down);
  const upR = up / total;
  const net = (lu - ld) / Math.max(1, lu + ld);
  const score = Math.round(100 * (
    0.28 * upR + 0.22 * Math.min(1, lu / 80) + 0.14 * Math.min(1, maxB / 5)
    + 0.14 * sector + 0.12 * Math.max(0, Math.min(1, vol))
    + 0.10 * Math.max(0, Math.min(1, (net + 1) / 2))));
  let label = "冰点", advice = "空仓或轻仓，等情绪修复的首板";
  if (score >= 80) { label = "过热 / 高潮"; advice = "次日接力风险大，警惕放量滞涨"; }
  else if (score >= 65) { label = "强势"; advice = "主线清晰，注意高低切换节奏"; }
  else if (score >= 50) { label = "偏暖"; advice = "结构性机会，聚焦强势板块龙头"; }
  else if (score >= 35) { label = "偏弱"; advice = "以观察为主，等右侧信号"; }
  return {
    score, label, advice, live: new Date().toTimeString().slice(0, 5),
    parts: { "上涨占比": +(upR * 100).toFixed(1), "涨停": lu, "跌停": ld, "最高板": maxB,
             "行业广度": +(sector * 100).toFixed(1) },
  };
}

async function liveSentiment(pools) {
  const S = state.snap, it = S && S.intraday;
  if (!it || !it.ladder_stats) return;
  const b = await liveBreadth();
  if (!b) return;
  if (!LIVE_EM.indBreadth || Date.now() - LIVE_EM.indTs > 180000) await refreshIndBreadth();
  const sector = LIVE_EM.indBreadth == null ? 0.5 : LIVE_EM.indBreadth;
  const maxB = Math.max(...Object.keys(it.ladder_stats.ladder || {}).map(Number), 0);
  const lu = it.ladder_stats.count || 0;
  const ld = typeof b.limit_down === "number" ? b.limit_down : (pools && pools.dtCount) || 0;
  it.sentiment = liveSentScore(b.up, b.down, lu, ld, maxB, sector, 0.6);
  renderBreadth(b, it.turnover, it.sentiment, S.premarket && S.premarket.prev);
}

/* 成交额：上证 + 深证 + 北证50 的当日成交额（腾讯字段 37，单位万元） */
function liveTurnover(q) {
  const S = state.snap, it = S && S.intraday;
  if (!it || !it.turnover) return false;
  const sum = ["sh000001", "sz399001", "bj899050"]
    .reduce((a, k) => a + ((q[k] && q[k].amt) || 0), 0);
  if (!sum) return false;
  it.turnover = Object.assign({}, it.turnover, {
    half_day: sum * 1e4, full: null,
    note: "沪深京全市场成交额（上证+深证+北证50，实时）",
  });
  return true;
}

/* 指数卡片：与顶部实时条同一批报价 */
function paintLiveIndices(q) {
  const S = state.snap, it = S && S.intraday;
  if (!it || !it.indices) return;
  let ch = false;
  const map = {};
  LIVE_IDX.forEach(([code, name]) => { map[name] = code; });
  it.indices.forEach((i) => {
    const v = q[map[i.name]];
    if (v && v.price) {
      const to = v.amt ? +(v.amt / 1e4).toFixed(1) : i.turnover;   // 万元 → 亿
      if (i.price !== v.price || i.chg !== v.chg || i.turnover !== to) {
        i.price = v.price; i.chg = v.chg; i.turnover = to; ch = true;
      }
    }
  });
  if (ch) renderIndices(it.indices, "实时 " + new Date().toTimeString().slice(0, 8));
}

/* 概念板块涨跌幅：用东财板块指数实时值覆盖（同花顺接口在浏览器端拿不到，收盘值只作存档） */
async function liveConcepts() {
  const S = state.snap, it = S && S.intraday;
  if (!it) return;
  const panel = it.zt_panel, ths = it.themes_ths;
  const names = [];
  ((panel && panel.rows) || []).forEach((r) => names.push(r.concept));
  ((panel && panel.new_rows) || []).forEach((r) => names.push(r.concept));
  ((ths && ths.items) || []).forEach((t) => names.push(t.name));
  const clean = [...new Set(names.filter(Boolean))];
  const map = {};
  clean.forEach((n) => { const cs = emCodes(n); if (cs.length) map[n] = cs; });
  const secids = [...new Set(Object.keys(map).flatMap((n) => map[n].map((c) => "90." + c)))];
  if (!secids.length) return;
  const q = await emQuotes(secids);
  const val = (n) => {
    const vs = (map[n] || []).map((c) => q[c] && q[c].chg).filter((v) => typeof v === "number");
    return vs.length ? +(vs.reduce((a, b) => a + b, 0) / vs.length).toFixed(2) : null;
  };
  let ch = false;
  ((panel && panel.rows) || []).forEach((r) => {
    const v = val(r.concept); if (v != null && v !== r.chg) { r.chg = v; r.chg_live = 1; ch = true; }
  });
  ((panel && panel.new_rows) || []).forEach((r) => {
    const v = val(r.concept); if (v != null && v !== r.chg) { r.chg = v; r.chg_live = 1; ch = true; }
  });
  ((ths && ths.items) || []).forEach((t) => {
    const v = val(t.name); if (v != null && v !== t.chg) { t.chg = v; t.chg_live = 1; ch = true; }
  });
  const stamp = new Date().toTimeString().slice(0, 8);
  if (panel && panel.live_chg_at !== stamp) { panel.live_chg_at = stamp; ch = true; }
  if (ch) { if (panel) renderThemeRow(panel); renderThemesThs(ths); }
}

/* ---- 与交易所同步的涨停/炸板/跌停池（东财接口按日实时返回） ---- */
async function livePools() {
  const d = new Date();
  const ds = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const get = async (ep) => {
    try {
      const u = `https://push2ex.eastmoney.com/${ep}?ut=7eea3edcaed734bea9cbfc24409ed989&dpt=wz.ztzt` +
        `&Pageindex=0&pagesize=300&sort=fbt%3Aasc&date=${ds}&_=${Date.now()}`;
      const j = await (await fetch(u, { cache: "no-store" })).json();
      const dd = (j && j.data) || {};
      return { count: typeof dd.tc === "number" ? dd.tc : null, pool: dd.pool || [] };
    } catch (e) { return { count: null, pool: [] }; }
  };
  const [zt, zb, dt] = await Promise.all([get("getTopicZTPool"), get("getTopicZBPool"), get("getTopicDTPool")]);
  return { zt, zb, dt, ztCount: zt.count, zbCount: zb.count, dtCount: dt.count };
}

function emTime(v) {
  const s = String(v || "").padStart(6, "0");
  if (s === "000000") return "";
  return `${s.slice(0, 2)}:${s.slice(2, 4)}`;
}

function ztTags(reason) {
  return String(reason || "").split("+").map((x) => x.trim())
    .filter((x) => x && x.length <= 12 && !x.endsWith("行业"));
}

function ztCatOf(tag, R) {
  let best = "", len = 0;
  for (const [cat, kws] of R.CATS) {
    for (const kw of kws) {
      if (tag.includes(kw) && kw.length > len) { best = cat; len = kw.length; }
    }
  }
  return best;
}

function ztClassify(tags, code6, R, prev) {
  const ts = tags.filter((t) => !(R.IND_ONLY || []).includes(t));
  if (ts.some((t) => R.EVENT.some((k) => t.includes(k)))) return "并购重组/国企改革";
  const order = R.CATS.map((x) => x[0]);
  const inds = ts.map((t) => ztCatOf(t, R)).filter((c) => c && c !== "并购重组/国企改革");
  if (inds.length) return inds.sort((a, b) => order.indexOf(a) - order.indexOf(b))[0];
  if (prev && prev[code6]) return prev[code6];
  if (ts.some((t) => R.CAPITAL.some((k) => t.includes(k)))) return "并购重组/国企改革";
  return "其他概念";
}

/* 用实时池重算「家数 / 梯队 / 封板率 / 两张题材卡的今 N只·M板」，只在结构真的变了才重绘，避免 15 秒闪一次 */
let LIVE_SIG = "";
function applyLiveStructure(pools, cnt) {
  const S = state.snap;
  if (!S || !S.intraday || !window.__ZTRULES__) return;
  if (S.date !== liveTodayStr()) return;
  const R = window.__ZTRULES__, PREV = window.__PREVCAT__ || {};
  const raw = pools.zt.pool || [];
  if (!raw.length) return;
  const pool = raw.map((r) => {
    const code6 = String(r.c || "");
    const tags = ztTags(String(r.hybk || ""));
    return {
      code6, name: r.n, boards: +(r.lbc || 1), first: emTime(r.fbt),
      cat: ztClassify(tags, code6, R, PREV), seal: +(r.fund || 0), amount: +(r.amount || 0),
    };
  });
  const sig = pool.map((x) => `${x.code6}:${x.boards}:${x.cat}`).join("|") + `#${pools.zbCount}/${pools.dtCount}`;
  if (sig === LIVE_SIG) return;
  LIVE_SIG = sig;

  const it = S.intraday;
  // 梯队 / 封板率 / 家数
  const ladder = {};
  pool.forEach((x) => { ladder[x.boards] = (ladder[x.boards] || 0) + 1; });
  const maxB = Math.max(...Object.keys(ladder).map(Number), 0);
  const zb = pools.zbCount || 0;
  it.ladder_stats = Object.assign({}, it.ladder_stats, {
    count: pool.length, max_boards: maxB, ladder,
    above2: pool.filter((x) => x.boards >= 2).length,
  });
  it.broken = {
    sealed: pool.length, ever: pool.length + zb, broken: zb,
    seal_rate: pool.length + zb ? +((pool.length / (pool.length + zb)) * 100).toFixed(1) : null,
    broken_rate: pool.length + zb ? +((zb / (pool.length + zb)) * 100).toFixed(1) : null,
  };
  it.breadth = Object.assign({}, it.breadth, { limit_up: pool.length, limit_down: pools.dtCount ?? it.breadth.limit_down });
  renderLadder(it.ladder_stats, it.broken);
  renderBreadth(it.breadth, it.turnover, it.sentiment, S.premarket && S.premarket.prev);

  // 题材归类只认服务端（同花顺涨停原因 + 简图）；浏览器端没有原因字段，
  // 旧做法按「行业板块」重算会覆盖服务端的归类，出现“写着 2 只、点开 0 只”的幽灵行，故不再重算。
  // 下面只保留两家数核对：合计与快照差异过大时不改结构，避免误导。
  // 只重算家数与板数：题材归属沿用服务端（按股票名映射），新冒出来、服务端还没归类的先记「其他概念」
  const track = it.zt_track;
  if (!window.__LIVECAT__ || window.__LIVECAT__.build !== window.__BUILD__) {
    const m = {};
    ((track && track.rows) || []).forEach((r) => {
      (r.t_stocks || []).forEach((x) => { const nm = tgParse(x).name; if (nm) m[nm] = r.cat; });
    });
    window.__LIVECAT__ = { build: window.__BUILD__, map: m };
  }
  const CATMAP = window.__LIVECAT__.map;
  const tCats = {};
  pool.forEach((x) => {
    const cat = CATMAP[x.name] || "其他概念";
    const d = tCats[cat] || (tCats[cat] = { count: 0, max: 0, stocks: [] });
    d.count += 1; d.max = Math.max(d.max, x.boards); d.stocks.push(`${x.name}${x.boards}`);
  });
  if (track && track.rows) {
    track.rows.forEach((r) => {
      const v = tCats[r.cat] || { count: 0, max: 0, stocks: [] };
      r.t_count = v.count; r.t_max = v.max; r.t_stocks = v.stocks;
      r.state = r.y_count === 0 ? "new" : v.count === 0 ? "fade"
        : v.count >= r.y_count ? "strong" : v.count >= 2 ? "keep" : "weak";
    });
    renderZtTrack(track);
  }

  const panel = it.zt_panel;
  if (panel && panel.rows) {
    const trByCat = {};
    (track && track.rows || []).forEach((r) => { trByCat[r.cat] = r; });
    panel.rows.forEach((r) => {
      const tr = trByCat[r.cat] || {};
      const yNames = new Set(((tr.y_stocks || [])).map((x) => tgParse(x).name));
      const now = (tCats[r.cat] || { stocks: [] }).stocks;
      r.new_first = now.map(tgParse).filter((x) => (x.boards || 1) === 1 && !yNames.has(x.name)).length;
      r.state = tr.state;
    });
    // 新增板块行同样只按服务端题材归属重算家数，保证“写着 N 只”和展开明细始终同源
    (panel.new_rows || []).forEach((r) => {
      const v = tCats[r.cat] || { count: 0, max: 0, stocks: [] };
      r.t_count = v.count; r.t_max = v.max; r.t_stocks = v.stocks;
    });
    renderThemeRow(panel);

  }
  if (it.ladder_stats && $("statRow")) {
    const meta = $("intraMeta");
    if (meta) meta.textContent = `实时 ${new Date().toTimeString().slice(0, 8)}（涨停家数 / 梯队实时；题材按服务端一档）`;
  }
}

function liveTodayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/* 线上文件已更新（服务端 10 分钟一档）时自动跟上：没展开明细就直接刷新，展开了就提示 */
async function checkBuild() {
  if (!liveMarketOpen() || !window.__OFFLINE__) return;
  try {
    const r = await fetch(location.pathname + location.search, { cache: "no-store" });
    const m = (await r.text()).match(/__BUILD__="([^"]+)"/);
    if (!m || !window.__BUILD__ || m[1] === window.__BUILD__) return;
    if (TG_OPEN == null && !location.hash.includes("pool")) location.reload();
    else showBuildPill();
  } catch (e) { /* 离线或网络受限时忽略 */ }
}

function showBuildPill() {
  if (document.getElementById("buildPill")) return;
  const el = document.createElement("div");
  el.id = "buildPill";
  el.className = "build-pill";
  el.textContent = "数据已更新 · 点此刷新";
  el.onclick = () => location.reload();
  document.body.appendChild(el);
}

function restartLive(s) {
  if (LIVE_TIMER) { clearInterval(LIVE_TIMER); LIVE_TIMER = null; }
  if (LIVE_BUILD_TIMER) { clearInterval(LIVE_BUILD_TIMER); LIVE_BUILD_TIMER = null; }
  if (!window.__OFFLINE__ || !s) return;
  // 盘前快照（还没有 intraday 段）：挂一个重载看门狗，首档盘中数据一发布就自动换成它
  if (!s.intraday) {
    const today = liveTodayStr();
    if (liveMarketOpen() && s.date === today) {
      if (LIVE_BUILD_TIMER) clearInterval(LIVE_BUILD_TIMER);
      LIVE_BUILD_TIMER = setInterval(checkBuild, 60000);
      const bar = ensureLiveBar();
      if (bar) bar.innerHTML = `<span class="lb-tag off"><i></i>开盘首档</span><span class="lb-cnt">盘中首档数据 09:30 抓取、约 09:31–09:33 发布，发布后本页自动刷新</span>`;
    }
    return;
  }
  const isToday = s.date === new Date().toISOString().slice(0, 10) || s.date === (() => {
    const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  })();
  if (!isToday) {
    const bar = document.getElementById("liveBar");
    if (bar) bar.remove();
    // 页面还是上一个交易日的快照：开盘后自动重新加载一次当天的最新版（每天只自动刷一次，避免循环）
    const key = "liveReload_" + liveTodayStr();
    let pinnedHist = false;
    try { pinnedHist = !!new URLSearchParams(location.search).get("date"); } catch (e) {}
    // 用户在看好历史日期（URL 带 ?date=）时不要自动重载，否则会被弹回今天
    if (window.__OFFLINE__ && liveMarketOpen() && !pinnedHist && !sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, "1");
      setTimeout(() => location.reload(), 2000);
    }
    scheduleLiveWake();
    return;
  }
  if (!liveMarketOpen()) {
    const el = ensureLiveBar();
    if (el) el.innerHTML = `<span class="lb-tag off"><i></i>非交易时段</span><span class="lb-cnt">实时行情在北京时间 09:30–11:30 / 13:00–15:00 自动刷新（到点自动接上，无需手动刷新）｜当前显示 ${esc(s.intraday.as_of || s.as_of || "")} 快照</span>`;
    scheduleLiveWake();
    return;
  }
  LIVE_SIG = "";
  LIVE_FAIL = 0;
  liveTick();
  armLive();
  LIVE_BUILD_TIMER = setInterval(checkBuild, 90000);
}

/* 网页版：空闲时预取上一交易日，切日期基本不用等 */
window.addEventListener("load", () => {
  try {
    if (!window.__DATA_BASE__ || !window.__DATES__ || !window.__DATES__.length) return;
    const idle = window.requestIdleCallback || ((f) => setTimeout(f, 400));
    idle(() => {
      const cur = (window.__SNAP__ && window.__SNAP__.date) || new Date().toISOString().slice(0, 10);
      const prev = window.__DATES__.filter((d) => d < cur).slice(-1)[0];
      if (prev) ensureSnap(prev).catch(() => {});
    });
  } catch (e) {}
});
