/**
 * Shared First Light UI shell, styles, and vanilla-JS interactive explorer
 * for /nfl/teams/, /nba/teams/, and /mlb/teams/.
 *
 * Pure static HTML crawlable by search engines; vanilla JS enhances sorting,
 * search, conference/edge filter pills, and Power Table vs Division Grid view.
 */
"use strict";

const HUB_CSS = `
.hub-shell{max-width:1140px;margin:0 auto;}
.sport-tabs{display:inline-flex;gap:4px;padding:4px;background:var(--bg-elev);border:1px solid var(--border);border-radius:999px;margin:0 0 14px;max-width:100%;}
.sport-tabs a{padding:6px 14px;border-radius:999px;font-size:.82rem;font-weight:800;letter-spacing:.02em;color:var(--text-dim);text-decoration:none;white-space:nowrap;transition:background .15s,color .15s;}
@media(max-width:420px){.sport-tabs a{padding:6px 11px;font-size:.78rem;}}
.sport-tabs a:hover{color:var(--text);text-decoration:none;}
.sport-tabs a.active{background:var(--accent2);color:#FDFBF7;box-shadow:0 4px 12px rgba(26,37,53,.18);}

.hub-hero{margin:0 0 18px;}
.hub-hero .eyebrow{color:var(--gold-deep);font-size:.74rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;margin:0 0 6px;}
.hub-hero h1{font-family:"EB Garamond",Georgia,serif;font-size:clamp(2rem,3.6vw,2.7rem);font-weight:600;letter-spacing:-.02em;line-height:1.08;margin:0 0 8px;color:var(--accent2);}
.hub-hero .subtitle{font-size:.96rem;color:var(--text-dim);max-width:780px;margin:0;line-height:1.55;}

.edge-strip{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:18px 0 20px;}
@media(max-width:960px){.edge-strip{grid-template-columns:repeat(2,minmax(0,1fr));}}
@media(max-width:520px){.edge-strip{grid-template-columns:1fr;}}
.edge-card{background:var(--bg-card);border:1px solid var(--border);border-top:3px solid var(--accent);border-radius:14px;padding:13px 15px;display:flex;flex-direction:column;gap:6px;box-shadow:var(--shadow-sm);text-decoration:none;color:inherit;transition:transform .12s,border-color .15s;}
.edge-card:hover{transform:translateY(-1px);border-color:var(--accent2);text-decoration:none;}
.edge-card.navy{background:var(--accent2);color:#F5F0E8;border-color:var(--accent2);border-top-color:var(--accent);}
.edge-card .ec-k{font-size:.66rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--gold-deep);}
.edge-card.navy .ec-k{color:#E4C878;}
.edge-card .ec-row{display:flex;align-items:center;gap:10px;}
.edge-card img{width:32px;height:32px;object-fit:contain;flex-shrink:0;}
.edge-card .ec-name{font-size:1.08rem;font-weight:800;line-height:1.2;}
.edge-card .ec-val{margin-left:auto;font-size:1.25rem;font-weight:900;font-variant-numeric:tabular-nums;color:var(--accent2);}
.edge-card.navy .ec-val{color:#E4C878;}
.edge-card .ec-sub{font-size:.8rem;color:var(--text-dim);line-height:1.4;}
.edge-card.navy .ec-sub{color:rgba(245,240,232,.8);}
.edge-card .ec-sub b{color:var(--text);}
.edge-card.navy .ec-sub b{color:#fff;}

.hub-controls{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:11px 14px;margin:0 0 14px;}
.hub-pills{display:flex;flex-wrap:wrap;gap:6px;align-items:center;}
.hub-pill{border:1px solid var(--border);background:var(--bg);color:var(--text-dim);border-radius:999px;padding:6px 12px;font-size:.8rem;font-weight:700;cursor:pointer;font-family:inherit;transition:all .12s;}
.hub-pill:hover{border-color:var(--accent2);color:var(--text);}
.hub-pill.active{background:var(--accent2);color:#FDFBF7;border-color:var(--accent2);}
.hub-right{display:flex;flex-wrap:wrap;gap:8px;align-items:center;}
.hub-search{border:1px solid var(--border);background:var(--bg);color:var(--text);border-radius:999px;padding:6px 13px;font-size:.84rem;font-family:inherit;width:190px;outline:none;}
.hub-search:focus{border-color:var(--accent2);background:#fff;}
.view-seg{display:inline-flex;background:var(--bg-elev);border:1px solid var(--border);border-radius:999px;padding:2px;}
.view-seg button{border:0;background:transparent;color:var(--text-dim);padding:5px 11px;border-radius:999px;font-size:.78rem;font-weight:800;cursor:pointer;font-family:inherit;}
.view-seg button.active{background:var(--bg-card);color:var(--accent2);box-shadow:0 2px 6px rgba(26,37,53,.1);}
.hub-count{font-size:.78rem;color:var(--text-dim);margin:0 0 8px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;}

.power-wrap{background:var(--bg-card);border:1px solid var(--border);border-radius:16px;overflow:hidden;box-shadow:var(--shadow-sm);}
.power-scroll{overflow-x:auto;-webkit-overflow-scrolling:touch;}
table.power-tbl{width:100%;border-collapse:collapse;font-size:.88rem;}
table.power-tbl thead th{background:var(--bg-elev);padding:10px 10px;text-align:left;font-size:.67rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--text-dim);border-bottom:1px solid var(--border);white-space:nowrap;user-select:none;}
table.power-tbl thead th.sortable{cursor:pointer;}
table.power-tbl thead th.sortable:hover{color:var(--accent2);}
table.power-tbl thead th.sorted{color:var(--accent2);}
table.power-tbl thead th.sorted::after{content:" \\25BE";font-size:.72rem;}
table.power-tbl thead th.sorted.asc::after{content:" \\25B4";}
table.power-tbl thead th.num,table.power-tbl tbody td.num{text-align:right;font-variant-numeric:tabular-nums;}
table.power-tbl tbody tr{border-bottom:1px solid var(--border);transition:background .1s;}
table.power-tbl tbody tr:last-child{border-bottom:0;}
table.power-tbl tbody tr:hover{background:#F8F4EC;}
table.power-tbl tbody td{padding:10px 10px;vertical-align:middle;}
.rk-cell{font-family:"EB Garamond",Georgia,serif;font-weight:700;font-size:1.05rem;color:var(--gold-deep);width:36px;text-align:center;}
.tm-cell{display:flex;align-items:center;gap:10px;min-width:175px;}
.tm-logo{width:28px;height:28px;object-fit:contain;flex-shrink:0;}
.tm-logo-fallback{width:28px;height:28px;border-radius:50%;background:var(--accent2);color:#E4C878;font-size:.68rem;font-weight:800;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;}
.tm-name{font-weight:800;color:var(--accent2);display:block;line-height:1.2;}
.tm-div{font-size:.72rem;color:var(--text-dim);display:block;}
.rec-main{font-weight:800;color:var(--text);white-space:nowrap;}
.rec-sub{display:block;font-size:.73rem;color:var(--text-dim);white-space:nowrap;}
.rec-sub .pos{color:var(--good);font-weight:700;}
.rec-sub .neg{color:var(--danger);font-weight:700;}

.pwr-box{display:flex;align-items:center;justify-content:flex-end;gap:8px;min-width:105px;}
.pwr-bar{width:54px;height:7px;background:var(--bg-elev);border-radius:999px;overflow:hidden;flex-shrink:0;}
.pwr-fill{height:100%;background:linear-gradient(90deg,var(--accent2),var(--accent));border-radius:999px;}
.pwr-num{font-weight:900;font-size:.96rem;color:var(--accent2);min-width:38px;text-align:right;font-variant-numeric:tabular-nums;}

.splits{display:flex;gap:5px;flex-wrap:nowrap;justify-content:flex-end;}
.sp-chip{background:var(--bg-elev);border:1px solid var(--border);border-radius:7px;padding:2px 6px;font-size:.73rem;font-variant-numeric:tabular-nums;white-space:nowrap;color:var(--text);}
.sp-chip small{color:var(--text-dim);font-weight:700;margin-right:2px;font-size:.64rem;}
.sp-chip.hi{border-color:rgba(47,110,74,.4);background:rgba(47,110,74,.08);color:var(--good);font-weight:700;}
.sp-chip.lo{border-color:rgba(166,58,46,.32);background:rgba(166,58,46,.06);color:var(--danger);}

.acc-pill{display:inline-block;padding:2px 8px;border-radius:999px;font-size:.76rem;font-weight:800;font-variant-numeric:tabular-nums;background:var(--bg-elev);color:var(--text);white-space:nowrap;}
.acc-pill.hi{background:rgba(47,110,74,.12);color:var(--good);}
.acc-pill.lo{background:rgba(166,58,46,.1);color:var(--danger);}

.next-cell{min-width:185px;}
.next-link{display:inline-flex;flex-direction:column;gap:2px;text-decoration:none;color:var(--text);padding:5px 9px;border-radius:10px;border:1px solid var(--border);background:var(--bg);transition:border-color .12s,background .12s;width:100%;}
.next-link:hover{border-color:var(--accent2);background:#fff;text-decoration:none;}
.next-top{font-size:.8rem;font-weight:700;display:flex;justify-content:space-between;gap:6px;align-items:center;}
.next-bot{font-size:.73rem;color:var(--text-dim);display:flex;flex-wrap:wrap;gap:5px;align-items:center;}
.edge-badge{display:inline-block;padding:1px 6px;border-radius:999px;font-size:.66rem;font-weight:800;letter-spacing:.03em;white-space:nowrap;}
.edge-badge.call{background:var(--accent2);color:#E4C878;}
.edge-badge.val{background:rgba(47,110,74,.14);color:var(--good);}
.edge-badge.fade{background:rgba(166,58,46,.12);color:var(--danger);}
.edge-badge.lotto{background:rgba(201,168,76,.22);color:var(--gold-deep);}
.edge-badge.bye{background:var(--bg-elev);color:var(--text-dim);}

.div-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px;}
.div-card{background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:14px 15px;box-shadow:var(--shadow-sm);}
.div-card h2{font-family:"EB Garamond",Georgia,serif;font-size:1.18rem;font-weight:600;margin:0 0 10px;padding-bottom:7px;border-bottom:1px solid var(--border);color:var(--accent2);display:flex;justify-content:space-between;align-items:baseline;}
.div-card h2 span{font-family:"Onest",sans-serif;font-size:.66rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--text-dim);}
.div-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px;}
.div-item{display:grid;grid-template-columns:26px 1fr auto;gap:9px;align-items:center;padding:6px 7px;border-radius:10px;transition:background .1s;}
.div-item:hover{background:var(--bg);}
.div-item img{width:26px;height:26px;object-fit:contain;}
.div-item .di-mid{min-width:0;}
.div-item .di-top{display:flex;align-items:baseline;gap:6px;flex-wrap:wrap;}
.div-item .di-name{font-weight:800;font-size:.9rem;color:var(--accent2);}
.div-item .di-rec{font-size:.76rem;font-weight:700;color:var(--text-dim);font-variant-numeric:tabular-nums;}
.div-item .di-sub{font-size:.74rem;color:var(--text-dim);line-height:1.35;margin-top:1px;}
.div-item .di-sub a{color:var(--accent2);font-weight:700;}
.div-item .di-rk{text-align:right;font-variant-numeric:tabular-nums;}
.div-item .di-rk b{display:block;font-size:.92rem;color:var(--accent2);}
.div-item .di-rk small{display:block;font-size:.66rem;color:var(--gold-deep);font-weight:800;}

.hub-guide{margin:20px 0 0;background:var(--bg-card);border:1px solid var(--border);border-radius:14px;padding:14px 16px;}
.hub-guide summary{cursor:pointer;font-weight:800;font-size:.9rem;color:var(--accent2);}
.hub-guide ul{margin:10px 0 2px;padding-left:18px;font-size:.86rem;color:var(--text-dim);line-height:1.6;}
.hub-guide b{color:var(--text);}

.hidden{display:none !important;}
@media(max-width:760px){
  .hub-controls{padding:10px 12px;}
  .hub-search{width:100%;}
  .hub-right{width:100%;justify-content:space-between;}
  .hide-md{display:none;}
}
@media(max-width:520px){
  .hide-sm{display:none;}
  .pwr-bar{display:none;}
  .tm-cell{min-width:130px;}
  .next-cell{min-width:140px;}
}
`;

function sportTabs(active) {
  const items = [
    ["nfl", "/nfl/teams/", "NFL Teams"],
    ["nba", "/nba/teams/", "NBA Teams"],
    ["mlb", "/mlb/teams/", "MLB Teams"],
  ];
  return `<nav class="sport-tabs" aria-label="Switch sport">${items.map(([k, href, label]) =>
    `<a href="${href}"${k === active ? ' class="active" aria-current="page"' : ""}>${label}</a>`).join("")}</nav>`;
}

const HUB_JS = `<script>
(function(){
  const tbl = document.getElementById("power-table");
  const tbody = tbl && tbl.querySelector("tbody");
  const divWrap = document.getElementById("view-divisions");
  const tblWrap = document.getElementById("view-table");
  const searchEl = document.getElementById("hub-search");
  const countEl = document.getElementById("hub-showing");
  if (!tbl || !tbody) return;

  let activeFilter = "all";
  let sortKey = "rank";
  let sortAsc = true;

  function applyFilters() {
    const q = (searchEl ? searchEl.value : "").trim().toLowerCase();
    const rows = Array.from(tbody.querySelectorAll("tr"));
    let shown = 0;
    for (const r of rows) {
      const conf = r.dataset.conf || "";
      const hasNext = r.dataset.next === "1";
      const hasEdge = r.dataset.edge === "1";
      const post = r.dataset.post === "1";
      const isB2b = r.dataset.b2b === "1";
      const isInj = r.dataset.inj === "1";
      const isHotAts = r.dataset.hotats === "1";
      const text = (r.dataset.search || "").toLowerCase();
      let ok = true;
      if (activeFilter === "next") ok = hasNext;
      else if (activeFilter === "edges") ok = hasEdge;
      else if (activeFilter === "post") ok = post;
      else if (activeFilter === "b2b") ok = isB2b;
      else if (activeFilter === "inj") ok = isInj;
      else if (activeFilter === "hotats") ok = isHotAts;
      else if (activeFilter !== "all") ok = conf === activeFilter;
      if (ok && q && !text.includes(q)) ok = false;
      r.classList.toggle("hidden", !ok);
      if (ok) shown++;
    }
    if (divWrap) {
      for (const item of divWrap.querySelectorAll(".div-item")) {
        const conf = item.dataset.conf || "";
        const hasNext = item.dataset.next === "1";
        const hasEdge = item.dataset.edge === "1";
        const post = item.dataset.post === "1";
        const isB2b = item.dataset.b2b === "1";
        const isInj = item.dataset.inj === "1";
        const isHotAts = item.dataset.hotats === "1";
        const text = (item.dataset.search || "").toLowerCase();
        let ok = true;
        if (activeFilter === "next") ok = hasNext;
        else if (activeFilter === "edges") ok = hasEdge;
        else if (activeFilter === "post") ok = post;
        else if (activeFilter === "b2b") ok = isB2b;
        else if (activeFilter === "inj") ok = isInj;
        else if (activeFilter === "hotats") ok = isHotAts;
        else if (activeFilter !== "all") ok = conf === activeFilter;
        if (ok && q && !text.includes(q)) ok = false;
        item.classList.toggle("hidden", !ok);
      }
      for (const card of divWrap.querySelectorAll(".div-card")) {
        const vis = card.querySelectorAll(".div-item:not(.hidden)").length;
        card.classList.toggle("hidden", vis === 0);
      }
    }
    if (countEl) countEl.textContent = "Showing " + shown + " of " + rows.length + " teams";
  }

  function applySort(key, defaultDesc) {
    if (sortKey === key) sortAsc = !sortAsc;
    else { sortKey = key; sortAsc = !defaultDesc; }
    const rows = Array.from(tbody.querySelectorAll("tr"));
    rows.sort((a, b) => {
      const av = a.dataset[key], bv = b.dataset[key];
      const an = Number(av), bn = Number(bv);
      if (Number.isFinite(an) && Number.isFinite(bn) && av !== "" && bv !== "") {
        return sortAsc ? an - bn : bn - an;
      }
      return sortAsc ? String(av || "").localeCompare(String(bv || "")) : String(bv || "").localeCompare(String(av || ""));
    });
    for (const r of rows) tbody.appendChild(r);
    for (const th of tbl.querySelectorAll("thead th.sortable")) {
      th.classList.toggle("sorted", th.dataset.sort === key);
      th.classList.toggle("asc", th.dataset.sort === key && sortAsc);
    }
  }

  document.querySelectorAll(".hub-pill[data-filter]").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".hub-pill[data-filter]").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      activeFilter = btn.dataset.filter;
      applyFilters();
    });
  });

  if (searchEl) searchEl.addEventListener("input", applyFilters);

  tbl.querySelectorAll("thead th.sortable").forEach(th => {
    th.addEventListener("click", () => applySort(th.dataset.sort, th.dataset.dir === "desc"));
  });

  document.querySelectorAll(".view-seg button[data-view]").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".view-seg button[data-view]").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      const v = btn.dataset.view;
      if (tblWrap) tblWrap.classList.toggle("hidden", v !== "table");
      if (divWrap) divWrap.classList.toggle("hidden", v !== "divisions");
    });
  });

  applyFilters();
})();
</script>`;

module.exports = { HUB_CSS, HUB_JS, sportTabs };
