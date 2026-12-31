/**
 * 纯离线本地 Canvas 打卡纪念海报生成器（暖纸编辑书卷风，无需任何外网请求）
 */

function wrapText(ctx, text, maxWidth) {
  const lines = [];
  const hasSpaces = /\s/.test(text);
  const tokens = hasSpaces ? text.split(/\s+/) : [...text];
  let cur = '';
  for (const tk of tokens) {
    const test = cur ? (hasSpaces ? `${cur} ${tk}` : `${cur}${tk}`) : tk;
    if (ctx.measureText(test).width > maxWidth && cur) {
      lines.push(cur);
      cur = tk;
    } else {
      cur = test;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

export function renderCheckinPoster({
  dateEn,
  dateCn,
  bookName,
  reviewed,
  mastered,
  total,
  streak,
  quote,
  sampleWords = [],
}) {
  const W = 900;
  const H = 1200;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // 1) 暖纸底色与轻微光晕
  ctx.fillStyle = '#F6F2EA';
  ctx.fillRect(0, 0, W, H);

  const grad = ctx.createRadialGradient(180, 120, 20, 180, 120, 560);
  grad.addColorStop(0, 'rgba(31, 78, 70, 0.10)');
  grad.addColorStop(1, 'rgba(31, 78, 70, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  const grad2 = ctx.createRadialGradient(760, 1020, 20, 760, 1020, 480);
  grad2.addColorStop(0, 'rgba(200, 90, 50, 0.10)');
  grad2.addColorStop(1, 'rgba(200, 90, 50, 0)');
  ctx.fillStyle = grad2;
  ctx.fillRect(0, 0, W, H);

  // 2) 外框细线（书页版心）
  ctx.strokeStyle = '#DDD4C3';
  ctx.lineWidth = 2;
  ctx.strokeRect(46, 46, W - 92, H - 92);

  // 3) 顶部报头
  ctx.fillStyle = '#1F4E46';
  ctx.beginPath();
  ctx.roundRect(84, 88, 52, 52, 12);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 24px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('DL', 110, 115);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#1E2320';
  ctx.font = 'bold 26px Georgia, serif';
  ctx.fillText('Daily Lexicon', 152, 106);
  ctx.fillStyle = '#58605B';
  ctx.font = '500 17px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('每日英语词笺 · 学习打卡纪念', 152, 134);

  // 日期胶囊
  ctx.fillStyle = '#1F4E46';
  ctx.beginPath();
  ctx.roundRect(W - 210, 94, 126, 38, 8);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 18px Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(dateEn || 'TODAY', W - 147, 114);

  // 分割线
  ctx.strokeStyle = '#E2DACB';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(84, 174);
  ctx.lineTo(W - 84, 174);
  ctx.stroke();

  // 4) 主标题与连续打卡印章
  ctx.textAlign = 'left';
  ctx.fillStyle = '#58605B';
  ctx.font = '500 20px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(dateCn || '', 84, 224);

  ctx.fillStyle = '#1E2320';
  ctx.font = 'bold 46px Georgia, "Microsoft YaHei", serif';
  ctx.fillText(bookName || '每日英语', 84, 286);

  // 红色复古打卡印章
  ctx.save();
  ctx.translate(W - 166, 260);
  ctx.rotate(-0.12);
  ctx.strokeStyle = '#C85A32';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 62, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 52, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#C85A32';
  ctx.textAlign = 'center';
  ctx.font = 'bold 18px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('今日已打卡', 0, -10);
  ctx.font = 'bold 26px Georgia, serif';
  ctx.fillText(`${streak} DAYS`, 0, 22);
  ctx.restore();

  // 5) 三格数据卡
  const cards = [
    { label: '今日学习', value: `${reviewed}/${total}`, unit: '词' },
    { label: '扎实掌握', value: `${mastered}`, unit: '词' },
    { label: '连续坚持', value: `${streak}`, unit: '天' },
  ];
  const cardW = (W - 168 - 36) / 3;
  cards.forEach((c, idx) => {
    const x = 84 + idx * (cardW + 18);
    const y = 350;
    ctx.fillStyle = '#FFFDF9';
    ctx.strokeStyle = '#E2DACB';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x, y, cardW, 132, 16);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#818983';
    ctx.font = '600 18px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(c.label, x + 24, y + 36);

    ctx.fillStyle = idx === 2 ? '#C85A32' : '#1F4E46';
    ctx.font = 'bold 42px Georgia, serif';
    ctx.fillText(c.value, x + 24, y + 90);
    const vw = ctx.measureText(c.value).width;
    ctx.fillStyle = '#58605B';
    ctx.font = '500 18px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(c.unit, x + 32 + vw, y + 96);
  });

  // 6) 今日重点词摘录
  ctx.fillStyle = '#FFFDF9';
  ctx.strokeStyle = '#E2DACB';
  ctx.beginPath();
  ctx.roundRect(84, 514, W - 168, 250, 18);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#818983';
  ctx.font = 'bold 16px Consolas, monospace';
  ctx.fillText('TODAY\'S LEXICON HIGHLIGHTS', 114, 554);

  const list = sampleWords.slice(0, 4);
  list.forEach((item, i) => {
    const ry = 598 + i * 40;
    ctx.fillStyle = '#1F4E46';
    ctx.font = 'bold 23px Georgia, serif';
    ctx.fillText(item.w, 114, ry);
    const wWidth = ctx.measureText(item.w).width;

    ctx.fillStyle = '#58605B';
    ctx.font = '400 19px "PingFang SC", "Microsoft YaHei", sans-serif';
    const cn = (item.tr?.[0]?.cn || item.tr?.[0]?.en || '').slice(0, 26);
    ctx.fillText(cn, 134 + Math.max(140, wWidth), ry);
  });

  // 7) 每日金句卡片
  ctx.fillStyle = 'rgba(31, 78, 70, 0.08)';
  ctx.beginPath();
  ctx.roundRect(84, 796, W - 168, 248, 18);
  ctx.fill();

  ctx.fillStyle = '#1F4E46';
  ctx.fillRect(84, 796, 8, 248);

  ctx.fillStyle = '#1E2320';
  ctx.font = 'italic 26px Georgia, serif';
  const enLines = wrapText(ctx, `“${quote?.en || 'Small daily improvements lead to stunning results.'}”`, W - 236);
  enLines.slice(0, 3).forEach((line, i) => {
    ctx.fillText(line, 118, 848 + i * 38);
  });

  ctx.fillStyle = '#58605B';
  ctx.font = '400 20px "PingFang SC", "Microsoft YaHei", sans-serif';
  const cnLines = wrapText(ctx, quote?.cn || '日复一日的微小精进，终将带来惊人的蜕变。', W - 236);
  cnLines.slice(0, 2).forEach((line, i) => {
    ctx.fillText(line, 118, 964 + i * 30);
  });

  ctx.fillStyle = '#818983';
  ctx.font = '500 16px Georgia, serif';
  ctx.textAlign = 'right';
  ctx.fillText(`— ${quote?.author || 'Daily Lexicon'}`, W - 114, 1020);

  // 8) 底部落款
  ctx.textAlign = 'left';
  ctx.fillStyle = '#818983';
  ctx.font = '500 17px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('词海拾贝 · 积微成著', 84, H - 84);
  ctx.textAlign = 'right';
  ctx.font = '500 16px Consolas, monospace';
  ctx.fillText('DAILY LEXICON · OFFLINE & PWA EDITION', W - 84, H - 84);

  return canvas.toDataURL('image/png');
}
