// Single-file and ZIP downloads are built locally from the published assets.
// This module never reads the user's drafts, account details, or browser storage.
(() => {
  'use strict'
  const utf8 = new TextEncoder()
  const crcTable = Uint32Array.from({length:256}, (_, byte) => {
    for (let i = 0; i < 8; i++) byte = (byte >>> 1) ^ (byte & 1 ? 0xedb88320 : 0)
    return byte
  })
  function crc32(bytes) {
    let crc = 0xffffffff
    for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(byte ^ crc) & 255]
    return (crc ^ 0xffffffff) >>> 0
  }
  // STORE archives with UTF-8 names. No external compression service or script.
  function ryoZip(files, now = new Date()) {
    const error = () => { throw Error('Gói tải về có quá nhiều tệp hoặc quá lớn. Hãy chia thành gói nhỏ hơn.') }
    if (files.length >= 65535) error()
    const parts = [], records = [], names = new Set()
    const date = (Math.max(0,Math.min(127,now.getFullYear() - 1980)) << 9) |
      ((now.getMonth() + 1) << 5) | now.getDate()
    const clock = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)
    let offset = 0, centralSize = 0
    for (const {name, data} of files) {
      if (!name || /[\\:\0]/.test(name) || name.split('/').some(s => !s || s === '.' || s === '..') ||
          names.has(name)) throw Error('Tên tệp trong gói tải về bị trùng hoặc không hợp lệ.')
      names.add(name)
      const filename = utf8.encode(name)
      const bytes = typeof data === 'string' ? utf8.encode(data) : data
      if (!(bytes instanceof Uint8Array)) throw Error('Không đọc được nội dung tệp.')
      if (filename.length > 65535 || bytes.length >= 0xffffffff) error()
      const local = new DataView(new ArrayBuffer(30))
      local.setUint32(0, 0x04034b50, true)
      local.setUint16(4, 20, true)
      local.setUint16(6, 0x0800, true)
      local.setUint16(10, clock, true)
      local.setUint16(12, date, true)
      local.setUint32(14, crc32(bytes), true)
      local.setUint32(18, bytes.length, true)
      local.setUint32(22, bytes.length, true)
      local.setUint16(26, filename.length, true)
      const record = new DataView(new ArrayBuffer(46))
      record.setUint32(0, 0x02014b50, true)
      record.setUint16(4, 20, true)
      new Uint8Array(record.buffer).set(new Uint8Array(local.buffer, 4), 6)
      record.setUint32(42, offset, true)
      parts.push(local.buffer, filename, bytes)
      records.push(record.buffer, filename)
      offset += local.byteLength + filename.length + bytes.length
      centralSize += record.byteLength + filename.length
      if (offset + centralSize + 22 >= 0xffffffff) error()
    }
    const end = new DataView(new ArrayBuffer(22))
    end.setUint32(0, 0x06054b50, true)
    end.setUint16(8, files.length, true)
    end.setUint16(10, files.length, true)
    end.setUint32(12, centralSize, true)
    end.setUint32(16, offset, true)
    return new Blob([...parts, ...records, end.buffer], {type:'application/zip'})
  }
  function required(files, key) {
    if (!Object.hasOwn(files, key) || typeof files[key] !== 'string')
      throw Error('Thiếu tệp ứng dụng ' + key + '. Vui lòng tải lại trang rồi thử lại.')
    return files[key]
  }
  const binary = /\.(?:png|jpe?g|woff2)$/i
  const sourceFiles = ['BAT-DAU.txt','KET-NOI.md','server.mjs','providers.mjs','server.test.mjs','.env.example','.gitignore']
  const isPublic = name => /^(?:assets\/)?[a-z0-9_-]+\.(?:js|css|png|jpe?g|woff2|svg|txt)$/i.test(name)
  const localKey = src => src.split(/[?#]/)[0].replace(/^\.?\//,'')
  function assetURL(files, path) {
    const name = localKey(path)
    const data = required(files, name)
    if (/\.svg$/i.test(name)) return 'data:image/svg+xml,' + encodeURIComponent(data)
    const mime = /\.png$/i.test(name) ? 'image/png' : /\.woff2$/i.test(name) ? 'font/woff2' : 'image/jpeg'
    return 'data:' + mime + ';base64,' + data
  }
  const quoteJSON = value => JSON.stringify(value).replace(/</g, '\\u003c')
  function offlinePage(files) {
    const assets = {}
    for (const name of Object.keys(files)) {
      if (isPublic(name) && /\.(?:png|jpe?g|svg)$/i.test(name)) assets['./'+name] = assetURL(files,name)
    }
    const guide = files['source/KET-NOI.md'] || required(files, 'ket-noi.txt')
    const scripts = ['globalThis.ryoAssets=' + quoteJSON(assets) + ';globalThis.ryoGuide=' + quoteJSON(guide) + ';']
    const licenses = ['FONT','LUCIDE','PHOTOS'].map(f => required(files, 'assets/'+f+'.txt')).join('\n\n')
    let page = required(files, 'index.html')
      .replace(/<link\b[^>]*>/gi, tag => {
        const href = tag.match(/\bhref=["']([^"']+)["']/i)?.[1]
        if (!href) return ''
        if (/\brel=["']icon["']/i.test(tag)) return '<link rel="icon" href="'+assetURL(files, href)+'">'
        if (!/\brel=["']stylesheet["']/i.test(tag)) return ''
        const css = required(files, localKey(href))
          .replace(/url\(\s*["']?((?:\.?\/)?assets\/[a-z0-9_.-]+)(?:\?[^)'"]*)?["']?\s*\)/gi,
            (_,path) => 'url("'+assetURL(files,path)+'")')
        return '<style>\n'+css+'\n</style>'
      })
      .replace(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>\s*<\/script\s*>/gi, (_,src) => {
        scripts.push(required(files, localKey(src)))
        return ''
      })
      .replace(/<a\b[^>]*href=["']\.\/ryo-ngoai-tuyen\.html["'][^>]*>[^<]*<\/a>/gi, '')
    if (scripts.length < 2 || !page.includes('</body>')) throw Error('Không tìm thấy mã ứng dụng để xuất tệp.')
    const inline = scripts.map(js => '<script>\n' + js.replace(/<\/script/gi, '<\\/script') + '\n</script>')
    return page.replace('</body>', () => '<!-- '+licenses.replace(/--/g,'- -')+' -->\n'+inline.join('\n')+'\n</body>')
  }
  function packageSite(files, html) {
    const entries = sourceFiles.map(name => ({name, data:required(files,'source/'+name)}))
    // Never package a real key, even if a populated example slipped into the source.
    const sample = entries.find(file => file.name === '.env.example').data
    if (/^[ \t]*[A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD)\s*=[ \t]*[^\s#]/im.test(sample))
      throw Error('Tệp cấu hình mẫu chứa dữ liệu riêng. Không thể đóng gói.')
    for (const [name, content] of Object.entries(files)) {
      if (!isPublic(name) || name === 'ryo-local.js') continue
      const data = binary.test(name) ? Uint8Array.from(atob(content), c => c.charCodeAt(0)) : content
      entries.push({name:'public/'+name, data})
    }
    // The local server only permits same-origin external scripts.
    entries.push({name:'public/ryo-local.js', data:'globalThis.ryoStandalone=true;'})
    entries.push({name:'public/index.html', data:required(files,'index.html')
      .replace('<head>', '<head>\n<script defer src="./ryo-local.js"></script>')})
    entries.push({name:'public/ryo-ngoai-tuyen.html', data:html})
    return ryoZip(entries)
  }
  async function ryoDownload(kind) {
    if (!['html','zip'].includes(kind)) throw Error('Hãy chọn tệp HTML hoặc ZIP.')
    if (globalThis.ryoAssets) throw Error('Bạn đang sử dụng bản ngoại tuyến. Vui lòng tải bản mới tại trang riêng của Ryo.')
    if (globalThis.ryoStandalone) {
      if (kind === 'html') return download('./ryo-ngoai-tuyen.html', 'ryo-ngoai-tuyen.html')
      throw Error('Gói tải về hiện tại đã có mã nguồn. Vui lòng lấy bản mới tại trang riêng của Ryo.')
    }
    let files
    try {
      const res = await fetch('/files.json', {cache:'no-store',credentials:'same-origin'})
      if (!res.ok) throw Error()
      files = await res.json()
    } catch {
      throw Error('Chưa tải được các tệp. Hãy kiểm tra kết nối và đăng nhập lại nếu cần.')
    }
    const html = offlinePage(files)
    const blob = kind === 'html' ? new Blob([html], {type:'text/html;charset=utf-8'}) : packageSite(files, html)
    const url = URL.createObjectURL(blob)
    try { download(url, kind === 'html' ? 'ryo-ngoai-tuyen.html' : 'van-phong-ryo.zip') }
    finally { setTimeout(() => URL.revokeObjectURL(url), 60000) }
  }
  globalThis.ryoZip = ryoZip
  globalThis.ryoDownload = ryoDownload
})()
