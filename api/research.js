// 類似記事リサーチ API（note.com 公開検索 api/v3）
// テーマで検索し、有料・無料の類似記事の実データと分析を返す。
// 分析は実測の集計のみ（販売数は公開されていないため扱わない）。

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";

async function noteFetch(url) {
  const r = await fetch(url, {
    headers: {
      "User-Agent": UA,
      Accept: "application/json, text/plain, */*",
      "Accept-Language": "ja,en-US;q=0.9,en;q=0.8",
      Referer: "https://note.com/",
    },
  });
  if (!r.ok) throw new Error(`note API ${r.status}`);
  return r.json();
}

function median(nums) {
  if (!nums.length) return null;
  const s = [...nums].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

function normalize(n) {
  return {
    key: n.key,
    title: n.name || "",
    author: (n.user && (n.user.nickname || n.user.name)) || "",
    price: n.price || 0,
    likes: n.like_count || 0,
    url:
      n.user && n.user.urlname && n.key
        ? `https://note.com/${n.user.urlname}/n/${n.key}`
        : null,
  };
}

const HOOK_WORDS = [
  "完全", "教科書", "方法", "コツ", "初心者", "秘密", "全公開", "ロードマップ",
  "まとめ", "実録", "体験", "保存版", "入門", "攻略", "大全", "解説", "やり方", "手順",
];

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const { theme } = req.body || {};
  if (!theme) return res.status(400).json({ error: "テーマが必要です" });

  try {
    const seen = new Map();
    // 有料記事を厚めに、有料検索3ページ（最大60件）
    for (let p = 0; p < 3; p++) {
      const j = await noteFetch(
        `https://note.com/api/v3/searches?context=note_for_sale&q=${encodeURIComponent(theme)}&size=20&start=${p * 20}`
      );
      const c = (j.data && j.data.notes_for_sale && j.data.notes_for_sale.contents) || [];
      if (!c.length) break;
      for (const n of c) if (n.key && !seen.has(n.key)) seen.set(n.key, normalize(n));
      if (j.data.notes_for_sale.is_last_page) break;
    }
    // 全体検索2ページ（無料記事も拾う）
    for (let p = 0; p < 2; p++) {
      const j = await noteFetch(
        `https://note.com/api/v3/searches?context=note&q=${encodeURIComponent(theme)}&size=20&start=${p * 20}`
      );
      const bucket = (j.data && j.data.notes) || {};
      const c = bucket.contents || [];
      if (!c.length) break;
      for (const n of c) if (n.key && !seen.has(n.key)) seen.set(n.key, normalize(n));
      if (bucket.is_last_page) break;
    }

    const all = [...seen.values()];
    const paid = all.filter((a) => a.price > 0);
    const free = all.filter((a) => a.price === 0);
    const prices = paid.map((a) => a.price);
    const priceBands = {
      le500: paid.filter((a) => a.price <= 500).length,
      b501_1000: paid.filter((a) => a.price > 500 && a.price <= 1000).length,
      b1001_3000: paid.filter((a) => a.price > 1000 && a.price <= 3000).length,
      gt3000: paid.filter((a) => a.price > 3000).length,
    };
    const titles = all.map((a) => a.title);
    const stats = {
      total: all.length,
      paidCount: paid.length,
      freeCount: free.length,
      priceMedian: median(prices),
      priceMin: prices.length ? Math.min(...prices) : null,
      priceMax: prices.length ? Math.max(...prices) : null,
      priceBands,
      likesMedian: median(all.map((a) => a.likes)),
      likesMax: all.length ? Math.max(...all.map((a) => a.likes)) : null,
      titlesWithNumbers: titles.filter((t) => /\d/.test(t)).length,
      titlesWithQuestion: titles.filter((t) => /？|\?|でしょうか|ませんか/.test(t)).length,
      titleAvgLength: titles.length
        ? Math.round(titles.reduce((s, t) => s + t.length, 0) / titles.length)
        : null,
      hookWords: HOOK_WORDS.map((w) => ({ word: w, count: titles.filter((t) => t.includes(w)).length }))
        .filter((x) => x.count > 0)
        .sort((a, b) => b.count - a.count)
        .slice(0, 8),
    };
    const top = [...all].sort((a, b) => b.likes - a.likes).slice(0, 10);

    const bandText = `〜500円${priceBands.le500}件／501〜1,000円${priceBands.b501_1000}件／1,001〜3,000円${priceBands.b1001_3000}件／3,001円〜${priceBands.gt3000}件`;
    const summaryText = [
      `テーマ「${theme}」の類似記事リサーチ（note公開検索の実データ）:`,
      `取得 ${stats.total}件（有料${stats.paidCount}件・無料${stats.freeCount}件）`,
      `有料の価格: 中央値${stats.priceMedian}円、範囲${stats.priceMin}〜${stats.priceMax}円、価格帯の分布: ${bandText}`,
      `スキ: 中央値${stats.likesMedian}、最大${stats.likesMax}（スキは販売数ではない）`,
      `タイトル: 平均${stats.titleAvgLength}字、数字入り${stats.titlesWithNumbers}/${stats.total}件、疑問形${stats.titlesWithQuestion}/${stats.total}件`,
      `タイトルによく出る言葉: ${stats.hookWords.map((h) => `${h.word}(${h.count}件)`).join("、") || "なし"}`,
      `反応が多い記事のタイトル: ${top.slice(0, 5).map((a) => `「${a.title}」（${a.price}円・スキ${a.likes}）`).join(" / ")}`,
    ].join("\n");

    return res.status(200).json({
      stats,
      top,
      summaryText,
      note: "noteの公開検索は緩いマッチングのため、無関係な記事が混ざる場合があります。スキは販売数ではありません。",
    });
  } catch (e) {
    return res.status(500).json({ error: String(e.message || e) });
  }
}
