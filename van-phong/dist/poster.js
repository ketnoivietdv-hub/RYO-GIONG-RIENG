/* Ryo poster renderer. The same canvas is used for preview and export. */
(() => {
  'use strict';

  const palettes = {
    mint: {
      bg: ['#F1FFF8', '#C9F8E9', '#80E5CC'], ink: '#063E3B', accent: '#007D6D',
      spot: '#FF7439', panel: '#04443D', label:'#A8F5D9', icon:'#8AFFDB',
      shade: '1,46,40', light: '#FFFFFF', orb: '#FFFFFF57'
    },
    orange: {
      bg: ['#BA320F', '#EC5016', '#FFB349'], ink: '#FFFCF5', accent: '#FFF2AC',
      spot: '#FFDC6F', panel: '#402017', label:'#FFDBAC', icon:'#FFD16E',
      shade: '70,20,0', light: '#FFEFBA', orb: '#FFE98148'
    },
    night: {
      bg: ['#071828', '#06384B', '#016A77'], ink: '#F5FCFF', accent: '#67FFD6',
      spot: '#FDAC46', panel: '#081D32', label:'#AAE0F2', icon:'#65F9D0',
      shade: '4,18,35', light: '#8CFFFC', orb: '#93FFF522'
    }
  };

  // Do not let an earlier, slower image load replace a newer edit.
  const current = new WeakMap();
  let lastSrc, lastImage;
  function loadImage(src) {
    if (lastSrc === src) return lastImage;
    lastSrc = src;
    lastImage = new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => {
        if (lastSrc === src) lastSrc = null;
        reject(new Error('Không đọc được ảnh. Bạn hãy thử chọn ảnh PNG hoặc JPG khác.'));
      };
      image.src = globalThis.ryoAssets?.[src] || src;
    });
    return lastImage;
  }

  function font(c, size, weight, tracking = 0) {
    c.font = weight + ' ' + size + 'px "Be Vietnam Pro", Arial, sans-serif';
    c.letterSpacing = (size * tracking).toFixed(2) + 'px';
  }

  function wrap(c, text, width) {
    const lines = [];
    const pixels = s => c.measureText(s).width;
    let line = '';
    for (const word of text.split(/\s+/)) {
      if (line && pixels(line + ' ' + word) > width) {
        lines.push(line);
        line = '';
      }
      if (pixels(word) <= width) {
        line += (line ? ' ' : '') + word;
      } else {
        for (const char of word) {
          if (line && pixels(line + char) > width) {
            lines.push(line);
            line = '';
          }
          line += char;
        }
      }
    }
    if (line) lines.push(line);
    // Balance short final lines without breaking Vietnamese syllables.
    for (let i = lines.length - 1; i > 0; i--) {
      const previous = lines[i-1].split(' ');
      while (previous.length > 1) {
        const next = previous.at(-1) + ' ' + lines[i];
        if (pixels(next) >= pixels(lines[i-1]) || pixels(next) > width) break;
        previous.pop();
        lines[i-1] = previous.join(' ');
        lines[i] = next;
      }
    }
    return lines;
  }

  function fitText(c, text, width, height, maxSize, isTitle) {
    const weight = isTitle ? 800 : 500;
    const spacing = isTitle ? -.05 : -.02;
    let size = maxSize, lines, step;
    do {
      font(c, size, weight, spacing);
      lines = wrap(c, text, width);
      step = Math.round(size * (isTitle ? 1.19 : 1.36));
      if (lines.length * step <= height || size < 14) break;
      size -= 2;
    } while (size > 0);
    return {size, step, lines, height: step * lines.length, weight, spacing};
  }

  function paintText(c, block, x, y, ink, accent, align) {
    const {size, step, lines, weight, spacing} = block;
    font(c, size, weight, spacing);
    c.textAlign = align;
    lines.forEach((line, index) => {
      c.fillStyle = index === lines.length - 1 && index > 0 ? accent : ink;
      c.fillText(line, x, y + step * (index + .5) + size * .345);
    });
  }

  function drawBrand(c, x, y, wide, name, area, color) {
    c.save();
    const brand = name.toLocaleLowerCase('vi');
    const logo = wide ? 57 : 72;
    font(c, logo, 800, -.075);
    const logoWidth = Math.min(wide ? 215 : 360, c.measureText(brand).width);
    font(c, wide ? 25 : 30, 700, -.02);
    const locationWidth = Math.min(wide ? 270 : 424, c.measureText(area).width);
    const offset = area ? 62 : 0;
    const total = 29 + logoWidth + offset + locationWidth;
    c.translate(wide ? x : x - total / 2, y);
    c.textAlign = 'left';
    c.fillStyle = color;
    c.strokeStyle = color;
    c.save();
    c.translate(28, 0);
    c.transform(1, 0, -.19, 1, 0, 0);
    c.lineWidth = logo * .09;
    c.lineCap = 'round';
    for (let i = 0; i < 2; i++) {
      c.beginPath();
      c.moveTo(i * 9 - 29, i * 12 - 7);
      c.lineTo(-6, i * 12 - 7);
      c.stroke();
    }
    font(c, logo, 800, -.075);
    c.fillText(brand, 0, logo * .245, logoWidth);
    c.restore();
    if (area) {
      c.translate(30 + logoWidth, 0);
      c.globalAlpha = .4;
      c.fillRect(30, -18, 2, 36);
      c.globalAlpha = 1;
      font(c, wide ? 25 : 30, 700, -.02);
      c.fillText(area, offset, wide ? 9 : 11, locationWidth);
    }
    c.restore();
  }

  function backdrop(c, w, h, p, photo, wide, story, textEnd) {
    const gradient = c.createLinearGradient(0, 0, wide ? w : w * .23, h);
    p.bg.forEach((color, i) => gradient.addColorStop(i / 2, color));
    c.fillStyle = gradient;
    c.fillRect(0, 0, w, h);
    if (photo) {
      const scale = Math.max(w / photo.width, h / photo.height);
      const pw = photo.width * scale, ph = photo.height * scale;
      c.drawImage(photo, (w - pw) / 2, (h - ph) / 2, pw, ph);
      const overlay = c.createLinearGradient(0, 0, wide ? w : 0, wide ? 0 : h);
      const stops = wide ? [[0,.94],[.35,.84],[.53,.7],[.82,.06],[1,.02]]
                         : [[0,.9],[.32,.74],[.49,.65],[.66,.04],[.78,.1],[1,.78]];
      stops.forEach(([at, a]) => overlay.addColorStop(at, 'rgba(' + p.shade + ',' + a + ')'));
      c.fillStyle = overlay;
      c.fillRect(0, 0, w, h);
      return;
    }
    c.save();
    const x = wide ? .77 * w : w * .5;
    const y = h * (wide ? .5 : story ? .61 : .64);
    const r = wide ? 350 : 630;
    const glow = c.createRadialGradient(x, y, r*.12, x, y, r);
    glow.addColorStop(0, p.orb);
    glow.addColorStop(1, p.orb.slice(0,7)+'00');
    c.fillStyle = glow;
    c.fillRect(0, 0, w, h);
    // Fade the decoration behind long headlines to keep the text legible.
    const from = wide ? 580 : textEnd;
    const ring = wide ? c.createLinearGradient(from,0,from+140,0)
                      : c.createLinearGradient(0,from,0,from+130);
    ring.addColorStop(0,p.light+'00');
    ring.addColorStop(1,p.light);
    c.strokeStyle = ring;
    c.globalAlpha = .22;
    c.lineWidth = wide ? 68 : 90;
    c.beginPath();
    c.arc(x, y + r*.16, r*.81, 0, Math.PI*2);
    c.stroke();
    c.lineWidth = 2;
    c.globalAlpha = .46;
    c.beginPath();
    c.arc(x, y + r*.16, r*.94, 0, Math.PI*2);
    c.stroke();
    c.restore();
  }

  function sparkle(c, x, y, r, color) {
    c.save();
    c.translate(x, y);
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(0,-r);
    for (let i = 0; i < 4; i++) {
      c.quadraticCurveTo(r*.1,-r*.1,r,0);
      c.rotate(Math.PI/2);
    }
    c.fill();
    c.restore();
  }

  function contactIcon(c, x, y, kind, p, scale) {
    c.save();
    c.translate(x, y);
    c.scale(scale, scale);
    c.fillStyle = p.icon;
    c.beginPath();
    c.arc(0,0,33,0,Math.PI*2);
    c.fill();
    c.strokeStyle = p.panel;
    c.fillStyle = p.panel;
    c.lineWidth = 3.6;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    if (kind === 'hours') {
      c.beginPath();
      c.arc(0,0,16.8,0,Math.PI*2);
      c.moveTo(0,-10);
      c.lineTo(0,.2);
      c.lineTo(7,4);
      c.stroke();
    } else {
      c.fill(new Path2D('M-13 -17 Q-17 -17 -17 -12 C-16 2 -3 16 12 17 Q17 17 17 13 L17 9 Q17 6 14 6 L9 4 Q6 3 4 6 L2 8 Q-6 4 -9 -3 L-6 -6 Q-4 -8 -5 -11 L-7 -16 Q-8 -17 -10 -17 Z'));
    }
    c.restore();
  }

  function contacts(c, x, y, w, h, data, p, wide, story) {
    if (!data.length) return;
    c.save();
    c.shadowBlur = 32;
    c.shadowOffsetY = 10;
    c.shadowColor = 'rgba(0,26,35,.14)';
    c.fillStyle = p.panel;
    c.beginPath();
    c.roundRect(x, y, w, h, wide ? 27 : 35);
    c.fill();
    c.shadowColor = 'transparent';
    c.textAlign = 'left';
    const col = w / data.length;
    const scale = wide ? .91 : story ? 1.12 : 1;
    const cy = y + h / 2;
    if (data.length === 2) {
      c.fillStyle = '#FFFFFF40';
      c.fillRect(x + col - 1, y + h * .24, 2, h * .52);
    }
    data.forEach(([kind, label, value], i) => {
      const iconGap = Math.round(87 * scale);
      const width = col - iconGap - 53;
      const valueFont = wide ? 37 : story ? 45 : 43;
      font(c, valueFont, 700, -.035);
      const columnWidth = Math.max(196, Math.min(width, c.measureText(value).width));
      const left = x + i * col + (col - columnWidth - iconGap) / 2;
      contactIcon(c, left + 33 * scale, cy, kind, p, scale);
      c.fillStyle = p.label;
      font(c, wide ? 17 : 20, 600, .065);
      c.fillText(label, left + iconGap, cy - (wide ? 9 : 12), width);
      c.fillStyle = '#FFFFFF';
      font(c, valueFont, 700, -.035);
      c.fillText(value, left + iconGap, cy + (wide ? 29 : 35), width);
    });
    c.restore();
  }

  const tidy = value => String(value ?? '').normalize('NFC').replace(/\s+/g,' ').trim();

  globalThis.drawRyoPoster = async function drawRyoPoster(canvas, options = {}) {
    const {profile = {}, photo, theme, format} = options;
    const job = {};
    current.set(canvas, job);
    const src = photo || './assets/courier.png';
    const [image] = await Promise.all([
      loadImage(src),
      ...[500,600,700,800].map(weight =>
        document.fonts.load(weight + ' 52px "Be Vietnam Pro"', 'Giồng Riềng').catch(() => {})
      )
    ]);
    if (current.get(canvas) !== job) return;
    const wide = format === 'wide', story = format === 'story';
    const w = canvas.width = wide ? 1200 : 1080;
    const h = canvas.height = wide ? 630 : story ? 1920 : 1080;
    const c = canvas.getContext('2d');
    c.imageSmoothingQuality = 'high';
    const p = palettes[theme] || palettes.mint;
    const ink = photo ? '#FFFFFF' : p.ink;
    const accent = photo ? p.icon : p.accent;
    const title = tidy(options.title) || 'Giao hàng tận nơi';
    const subtitle = tidy(options.subtitle);
    const area = tidy(profile.area);
    const name = tidy(profile.name) || 'Ryo';
    const digits = tidy(profile.phone).replace(/\D/g,'')
    const phone = digits==='0944896959'||digits==='84944896959'?'0944.89.69.59':tidy(profile.phone).replace(/^(0\d{3})(\d{3})(\d{3})$/, '$1 $2 $3');
    const hours = tidy(profile.hours);
    const data = [['phone','LIÊN HỆ',phone],['hours','GIỜ HOẠT ĐỘNG',hours]].filter(row => row[2]);

    const x = wide ? 59 : w/2;
    const y = wide ? 67 : story ? 221 : 75;
    const textWidth = wide ? 525 : 960;
    const headline = fitText(c,title,textWidth,wide ? 214 : story ? 392 : 234,wide ? 85 : story ? 150 : 111,true);
    const body = fitText(c,subtitle,textWidth-10,wide ? 104 : story ? 174 : 124,wide ? 29 : story ? 45 : 38,false);
    const gap = subtitle ? (wide ? 14 : story ? 35 : 18) : 0;
    const height = headline.height + gap + body.height;
    const top = wide ? 282 - height/2 : story ? 325 : 144;
    const alignment = wide ? 'left' : 'center';
    backdrop(c,w,h,p,photo ? image : null,wide,story,top+height);
    drawBrand(c, x, y, wide, name, area, photo ? ink : p.accent);
    if (photo) {
      c.shadowColor = 'rgba(0,0,0,.28)';
      c.shadowBlur = 13;
    }
    paintText(c,headline,x,top,ink,accent,alignment);
    paintText(c,body,x,top + headline.height + gap,ink,ink,alignment);
    c.shadowBlur = 0;

    const bottom = wide ? 481 : story ? 1532 : 907;
    if (!photo) {
      const imageTop = wide ? 42 : top + height + 21;
      const imageBottom = data.length ? bottom - 25 : h - (story ? 150 : 30);
      const boxWidth = wide ? 625 : 1070;
      const scale = Math.min(boxWidth / image.width, (imageBottom - imageTop) / image.height);
      const iw = image.width * scale, ih = image.height * scale;
      const ix = (wide ? 887 : w/2) - iw/2;
      const iy = (imageBottom + imageTop - ih) / 2;
      c.drawImage(image,ix,iy,iw,ih);
      sparkle(c,wide ? 686 : 99,iy + ih * .1,wide ? 21 : 30,p.spot);
      sparkle(c,wide ? 657 : 138,iy + ih * .2,wide ? 9 : 15,p.light);
      sparkle(c,wide ? 1110 : 952,iy + ih * .06,wide ? 16 : 23,p.spot);
    }
    const side = wide ? 55 : 49;
    contacts(c,side,bottom,w - side * 2,wide ? 110 : story ? 163 : 128,data,p,wide,story);
  };
})();
