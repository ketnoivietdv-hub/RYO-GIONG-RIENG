// Vietnamese offline templates. Never interpolate customer text or private notes.
(() => {
  'use strict';
  const ideas = [
    'Giao cơm trưa cho dân văn phòng',
    'Gửi hàng cho khách của shop',
    'Đi chợ mua hộ ngày bận rộn',
    'Rủ đồng nghiệp đặt trà sữa chung',
    'Giao đồ ăn ngày mưa',
    'Lưu ý khi gửi giấy tờ',
    'Hướng dẫn đặt giao hàng trên ứng dụng',
    'Giới thiệu khu vực và giờ hoạt động',
    'Nhắc khách kiểm tra phí giao hàng',
    'Cảm ơn khách đã đồng hành cùng Ryo'
  ];

  const clean = value => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').replace(/[.!]+$/, '') : '';
  const fold = value => clean(value).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
  const lowerFirst = value => value.charAt(0).toLowerCase() + value.slice(1);
  function context(input) {
    const { profile = {}, tone, prompt, channel, variant } = input;
    const select = (...choices) => choices[(Number.isSafeInteger(variant) && variant > 0 ? variant : 0) % choices.length];
    return {
      q: fold(prompt),
      name: clean(profile?.name) || 'Ryo',
      area: clean(profile?.area),
      hours: clean(profile?.hours),
      services: clean(profile?.services),
      pricing: clean(profile?.pricing),
      phone: clean(profile?.phone),
      formal: tone === 'Chuyên nghiệp',
      fun: tone === 'Vui vẻ',
      short: fold(channel).includes('zalo'),
      select
    };
  }

  // Match only familiar product names, never copy free-form instructions into an ad.
  const products = [
    'bánh mì', 'bánh kem', 'bánh sinh nhật', 'bánh tráng', 'bánh ngọt', 'bánh xèo', 'bánh cuốn',
    'bún đậu', 'bún bò', 'bún chả', 'bún riêu', 'bún thịt nướng', 'mì Quảng', 'hủ tiếu', 'bún cá', 'bún mắm', 'cháo',
    'cơm gà', 'cơm sườn', 'cơm tấm', 'cơm hộp', 'cơm trưa', 'cơm văn phòng', 'gà rán', 'pizza',
    'đồ ăn sáng', 'bữa sáng', 'bữa trưa', 'bữa tối', 'đồ ăn vặt', 'đồ ăn khuya', 'đồ ăn',
    'trà sữa', 'trà đào', 'trà chanh', 'trà trái cây', 'trà tắc', 'cà phê sữa', 'cà phê', 'matcha',
    'sinh tố', 'nước ép', 'nước mía', 'nước uống', 'đồ uống', 'trái cây', 'hoa quả', 'rau củ',
    'hoa tươi', 'quà tặng', 'quà sinh nhật', 'quà Tết', 'quần áo', 'mỹ phẩm', 'giày dép',
    'hồ sơ', 'giấy tờ', 'tài liệu', 'bưu phẩm', 'bưu kiện', 'linh kiện', 'sách vở', 'đồ dùng'
  ].map(label => [label, new RegExp('\\b' + fold(label) + '\\b')]);

  function post(input = {}) {
    const { q, name, area, hours, services, pricing, phone, formal, fun, short, select } = context(input);
    let item = products.find(([, re]) => re.test(q))?.[0];
    if (!item && /\b(cafe|coffee|ca phe)\b/.test(q)) item = 'cà phê';
    if (!item && /\bpho\b/.test(q) && /phở/i.test(input.prompt)) item = 'phở';
    const group = /\b(nhom|dat chung|dat cung|ca (team|nhom|phong)|dong nghiep|gom don)\b/.test(q);
    const lunch = /\b(trua|com van phong)\b/.test(q);
    const food = item === 'phở' || /\b(mon an|do an|do uong|nha hang|quan an|giao mon|an sang|an toi|an vat|an khuya|thuc an|food|nuoc uong|tra sua|ca phe|cafe|coffee|banh|bun|pizza|ga ran|com|bua|chao|hu tieu|mi quang|tra dao|tra chanh|tra tac|tra trai cay|matcha|sinh to|nuoc ep|nuoc mia)\b/.test(q);
    const where = area ? ' tại ' + area : '';
    const first = formal ? 'Quý khách' : 'Bạn';
    const ask = formal ? 'Vui lòng gửi' : 'Nhắn';
    let icon = '🛵', tag = 'GiaoHang', title, body;
    let action = select(
      `${ask} cho ${name} điểm lấy, điểm giao và loại hàng để kiểm tra phí trước khi đặt.`,
      `${first} cần giao gì hôm nay? ${ask} tin cho ${name} để được tư vấn.`,
      `${ask} tin cho ${name} hoặc mở ứng dụng để bắt đầu đặt giao hàng.`
    );
    if (/\b(cam on|tri an|dong hanh)\b/.test(q) && !/\b(uu dai|giam gia)\b/.test(q)) {
      icon = '💚';
      title = select(`Cảm ơn ${formal ? 'quý khách' : 'bạn'} đã chọn ${name}!`, `Gửi lời cảm ơn từ ${name}`);
      body = `Mỗi lần được tin tưởng giao một món đồ, ${name} lại có thêm động lực để phục vụ tốt hơn.`;
      action = `${first} muốn ${name} cải thiện điều gì trong chuyến giao tiếp theo? Hãy nhắn riêng cho ${name} nhé.`;
    } else if (/\b(uu dai|giam gia|khuyen mai|mien phi|ma giam|voucher|freeship|free ship)\b/.test(q)) {
      icon = '🎁';
      title = select('Đặt giao hàng, nhớ kiểm tra ưu đãi!', 'Có ưu đãi nào phù hợp với đơn của bạn?');
      body = 'Mỗi ưu đãi có thể có điều kiện riêng về khu vực, thời gian và giá trị đơn.';
      action = `Trước khi đặt${item ? ' ' + item : ' đơn'}, ${ask.toLowerCase()} tin cho ${name} để kiểm tra ưu đãi hiện có và điều kiện áp dụng.`;
    } else if (/\b(huong dan|cach dat|cach gui|dat lan dau)\b/.test(q)) {
      icon = '📱';
      title = select(`Lần đầu gửi hàng cùng ${name}?`, `Đặt giao hàng trên ứng dụng ${name}`);
      body = 'Chuẩn bị địa chỉ lấy và giao, thông tin người nhận cùng ghi chú về món hàng.';
      action = `Mở ứng dụng ${name}, nhập thông tin và kiểm tra lại địa chỉ cùng chi phí trước khi xác nhận.`;
    } else if (/\b(gia cuoc|phi giao|phi ship|bang gia|cuoc phi|phi van chuyen)\b/.test(q)) {
      title = select(`Gửi hàng${where} hết bao nhiêu?`, 'Kiểm tra phí giao trước khi đặt đơn');
      body = pricing ? `Mức phí tham khảo của ${name} là ${pricing}.` : 'Cùng một món hàng, hai điểm giao khác nhau có thể có mức phí khác nhau.';
      action = `${ask} riêng cho ${name} điểm lấy, điểm giao và loại hàng để kiểm tra phí cho chuyến của mình.`;
    } else if (/\b(gio (hoat dong|lam viec|mo cua)|khu vuc|pham vi|gioi thieu|dia ban)\b/.test(q) && !item) {
      title = select(`Giao hàng cùng ${name}${where}`, `${name} đồng hành trên từng chuyến giao${where}`);
      body = services && fold(services) !== 'giao hang'
        ? `${name} hỗ trợ ${lowerFirst(services)}.`
        : 'Cần gửi một món đồ cho người thân hay một đơn hàng cho khách? Mở ứng dụng và nhập điểm lấy cùng điểm giao hàng.';
      action = `${hours ? 'Giờ hoạt động của ' + name + ' là ' + hours + '. ' : ''}${ask} tin để kiểm tra tuyến giao trước khi đặt đơn.`;
    } else if (/\b(di cho|mua ho|mua gium|sieu thi|tap hoa)\b/.test(q)) {
      icon = '🛒';
      title = select('Bận việc, chưa kịp đi chợ?', 'Hôm nay, giỏ hàng của bạn cần gì?', 'Đi chợ ngày bận rộn');
      body = `Ghi sẵn danh sách ${item || 'món cần mua'}, số lượng và ngân sách dự kiến để việc mua hộ dễ dàng hơn.`;
      action = `${ask} danh sách và khu vực nhận cho ${name} để kiểm tra khả năng mua hộ và phí giao.`;
    } else if (/mưa/i.test(input.prompt || '') || /\b(mua gio|troi mua|ngay mua)\b/.test(q)) {
      icon = '☔';
      title = select('Trời mưa, ngại ra đường?', 'Ngày mưa, ở nhà vẫn tiện', 'Mưa rồi, mình đặt giao nhé?');
      body = `Nếu cần giao ${item || (food ? 'món từ quán quen' : 'hàng')}, bạn nhớ ghi rõ điểm nhận có mái che. Trời mưa có thể làm chuyến giao lâu hơn dự kiến.`;
      action = `${ask} tin cho ${name} để kiểm tra tuyến đường và khả năng nhận đơn khi trời mưa.`;
    } else if (food || ((group || lunch) && !item)) {
      const coffee = /ca phe|cafe|coffee/.test(q);
      icon = coffee ? '☕' : /tra sua|do uong|nuoc/.test(q) ? '🧋' : '🍱';
      tag = 'GiaoDoAn';
      const subject = item || (lunch ? 'cơm trưa' : /\bcom\b/.test(q) ? 'cơm' : 'món từ quán quen');
      title = group
        ? select(`Cả nhóm cùng đặt ${subject} nhé?`, `Một đơn ${subject} cho cả nhóm`, `Đến giờ gom đơn ${subject}!`)
        : lunch
          ? select(/\bvan phong\b/.test(q) ? 'Trưa nay văn phòng mình ăn gì?' : 'Trưa nay mình ăn gì?', `Giờ trưa, có ${name} cùng bạn`, 'Bận việc, chưa kịp đặt bữa trưa?')
          : select(`Hôm nay bạn muốn đặt ${subject}?`, `Đến giờ đặt ${subject} rồi!`, `Thèm ${subject} mà ngại đi xa?`);
      if (coffee && /\bsang\b/.test(q) && !group) {
        title = select(`Sáng nay bạn uống ${subject} gì?`, `Buổi sáng bắt đầu bằng một ly ${subject}`, `Đặt ${subject} cho một ngày mới!`);
      }
      body = group
        ? 'Gom lựa chọn của từng người vào một danh sách, ghi chú riêng cho từng món rồi hẹn một điểm nhận chung.'
        : lunch ? `Nếu muốn đặt ${subject}, bạn chỉ cần chọn quán, ghi rõ số lượng và dặn thêm những điều cần lưu ý.`
          : 'Chọn quán quen, ghi rõ số lượng và dặn thêm những điều cần lưu ý cho từng món.';
      action = `${ask} tên quán và điểm nhận cho ${name} để kiểm tra phí giao${where}.`;
    } else if (/\b(shop|cua hang|ban hang|chu quan|khach cua|chot don)\b/.test(q)) {
      icon = '📦';
      title = select('Shop vừa chốt đơn, cần người giao?', 'Shop lo đóng gói, ai lo giao hàng?', 'Đơn đã gói xong, đến lúc gửi đi!');
      body = `Chuẩn bị sẵn ${item || 'kiện hàng'}, ghi rõ thông tin người nhận và lưu ý khi vận chuyển.`;
      action = `${ask} riêng cho ${name} điểm lấy tại shop và khu vực khách nhận để kiểm tra phí giao.`;
    } else {
      const parcel = item || 'hàng';
      title = select(`Cần gửi ${parcel}${where}?`, `Gửi ${parcel} cùng ${name}`, `Hôm nay bạn cần giao ${parcel} đến đâu?`);
      body = `Một chuyến giao ${parcel} có thể giúp bạn tiết kiệm thời gian đi lại. Nhớ đóng gói cẩn thận và ghi rõ lưu ý cho người giao.`;
    }
    if (formal) {
      title = title.replace(/\s+nhé\?/g, '?').replace(/!$/, '').replace(/\bbạn\b/g, 'quý khách');
      body = body.replace(/\bbạn\b/g, 'quý khách');
      action = action.replace(/ nhé\./g, '.');
    } else if (fun) {
      title = title + ' ✨';
      action = action.replace(/(?: nhé)?\.$/, ' nhé!');
    }
    const contact = phone ? `Liên hệ ${name}${area && !(title + body + action).includes(area) ? where : ''} qua số ${phone}.` : '';
    const brandTag = clean(name).replace(/[^\p{L}\p{N}]/gu, '');
    const hashtags = !short && brandTag ? `#${brandTag} #${tag}` : '';
    const showBody = !short || group || /phi |gia |gio |mua |huong dan|gioi thieu/.test(q) || (item && !title.includes(item));
    return [formal ? title : icon + ' ' + title, showBody && body, [action, contact].filter(Boolean).join('\n'), hashtags].filter(Boolean).join('\n\n');
  }

  // Only compare an explicit local time against a single, unambiguous shift.
  function requestedTime(q, hours) {
    const shift = fold(hours).match(/^(?:tu )?([01]?\d|2[0-3])(?:[:h]([0-5]\d)?)?\s*(?:[-–—]|den|toi)\s*([01]?\d|2[0-3])(?:[:h]([0-5]\d)?)?$/);
    const clock = /\b([01]?\d|2[0-3])\s*(?::([0-5]\d)|(?:h|gio)\s*([0-5]\d)?)\s*(sang|trua|chieu|toi|dem|khuya)?\b/g;
    const times = [...q.matchAll(clock)];
    if (!shift || times.length !== 1 || /\b(doi|cho|mat|trong|hon|khoang|tu|duoc)\s+\d+\s*(gio|h)\b/.test(q)) return null;
    const [, h, colon, minutes, period] = times[0];
    let hour = Number(h);
    if (hour < 12 && (/^(trua|chieu|toi)$/.test(period || '') || (hour >= 6 && /^(dem|khuya)$/.test(period || '')))) hour += 12;
    if (hour === 12 && /^(dem|khuya)$/.test(period || '')) hour = 0;
    const minute = Number(colon || minutes || 0);
    const start = 60 * Number(shift[1]) + Number(shift[2] || 0);
    const end = 60 * Number(shift[3]) + Number(shift[4] || 0);
    const requested = 60 * hour + minute;
    if (start === end) return null;
    return {
      time: [hour, minute].map(x => String(x).padStart(2, '0')).join(':'),
      outside: start < end ? requested < start || requested >= end : requested >= end && requested < start
    };
  }

  function reply(input = {}) {
    const { q, name, area, hours, services, pricing, phone, formal, fun, short, select } = context(input);
    const you = formal ? 'quý khách' : 'bạn';
    const first = formal ? 'Quý khách' : 'Bạn';
    const ask = formal ? 'Vui lòng' : 'Bạn';
    const close = formal ? '.' : ' nhé.';
    const contact = phone ? `Nếu cần hỗ trợ ngay, ${you} có thể gọi ${phone}.` : '';
    const greet = formal ? `Xin chào quý khách.` : fun ? `Chào bạn 👋` : 'Dạ,';
    const hasCode = /\b(?:ma (?:don(?: hang)?|dh)|don (?:so|hang))\s*(?:la\s*)?[:#-]?\s*[a-z0-9-]*\d[a-z0-9-]{3,}\b|#[a-z0-9-]{4,}\b/.test(q);
    const check = hasCode
      ? `Nhân viên ${name} cần tra cứu mã đơn này để xác nhận tình trạng thực tế.`
      : `${ask} gửi riêng mã đơn để nhân viên ${name} kiểm tra${close}`;
    const parts = (...items) => items.filter(Boolean).join(short ? ' ' : '\n');
    const status = /\b(chua (nhan|giao|den|toi|thay)|bi tre|giao tre|qua tre|don tre|tre (roi|qua)|cham|muon qua|lau (qua|vay|the)|qua gio|cho mai|doi mai|ket don)\b/.test(q) || /trễ/i.test(input.prompt);
    // Prioritize problems with an existing order over sales or pricing questions.
    if (/\b(otp|lua dao|gia mao|mat khau|ma xac (minh|thuc)|chuyen khoan la)\b/.test(q)) {
      return parts(`${ask} tạm dừng giao dịch và không cung cấp mã OTP, mật khẩu hay thông tin ngân hàng cho bất kỳ ai.`, contact);
    }
    if (/\b(that lac|bi mat|lam mat|mat (don|do|kien)|bao (da )?giao|da giao.*chua nhan|sai (don|mon|hang|nguoi)|nham|thieu (mon|hang)|be vo|bi vo|bi hong|hu hong|mop|rach|do vo)\b/.test(q) || /mất hàng|mat hang/i.test(input.prompt)) {
      return parts(`${name} rất tiếc về sự cố này. ${check}`, 'Nếu có hình ảnh liên quan, vui lòng giữ lại để đối chiếu.', contact);
    }
    if (/\b(huy (don|chuyen)|doi (dia chi|noi nhan|diem|don)|sua (dia chi|don)|khong (nhan|lay) nua|hoan (tien|hang|phi)|tra hang|thu sai|tru tien|khieu nai|phan anh)\b/.test(q)) {
      return parts(`${name} rất tiếc vì sự bất tiện này. ${check}`, `Nhân viên cần đối chiếu tình trạng đơn trước khi xác nhận cách xử lý.`, contact);
    }
    if (status) {
      return parts(select(
        `${name} xin lỗi vì đã để ${you} chờ. ${check}`,
        `${name} rất tiếc vì đơn chưa tới như ${you} mong đợi. ${check}`
      ), contact);
    }
    if (/\b(don (?:hang )?(?:cua )?(?:toi|minh|em|anh|chi)|don (?:hang )?(o dau|toi dau|den dau|da|sao|giao chua)|tinh trang|tra (don|cuu)|kiem tra don|tim don|theo doi|vi tri|shipper|tai xe|sao chua|bao gio (den|toi)|khi nao (nhan|den|toi)|ma don)\b/.test(q) || hasCode) {
      return parts(check, contact);
    }
    if (/\b(gap (nguoi|nhan vien)|hotline|tong dai|lien he|so dt|so dien thoai|sdt|goi (dau|ai|so)|tu van vien)\b/.test(q)) {
      return phone ? `Số liên hệ của ${name} là ${phone}.${hours ? ' Giờ hoạt động của ' + name + ' là ' + hours + '.' : ''}` :
        `${ask} nhắn riêng nội dung cần hỗ trợ để nhân viên ${name} tiếp nhận${close}`;
    }
    const price = /\b(phi|gia|bao nhieu|bao tien|bao nhieu tien|cuoc|bn tien|tinh tien|may tien|ship bn|ship nhieu|mac khong)\b/.test(q);
    const promo = /\b(uu dai|khuyen mai|giam gia|voucher|mien phi|freeship|free ship|ma giam|ma km)\b/.test(q);
    const when = requestedTime(q, hours);
    const schedule = !!when || /\b(gio (lam|hoat dong|dong|mo|nao|nghi|con|bat dau|nay)|may gio|bao gio (mo|dong|nghi)|tu may|den may|toi may|dong cua|mo cua|nghi (le|tet)|chu nhat|ban dem|khuya|con (giao|hoat dong|lam|nhan|ship|chay|mo)|hom nay (co )?(giao|lam|nghi)|24\/?24|24\/?7|\d{1,2}h\d{0,2})\b/.test(q);
    const region = /\b(khu vuc|dia ban|pham vi|o dau|nhung dau|tinh nao|huyen nao|xa nao|ngoai huyen|lien tinh)\b/.test(q)
      || !schedule && /\b(co (giao|ship|chay)|(ship|giao|gui) (den|toi|ve|qua|sang|tai)|(cho|o|tai|ve|den|toi|qua) (xa|thi tran|huyen|ap|phuong))\b/.test(q);
    const duration = /\b(bao lau|mat may|ton may|khoang may|may phut|giao gap|hoa toc|gap lam|trong ngay)\b/.test(q);
    const special = /\b(co nhan|mua ho|di cho|thu ho|cod|ung tien|thanh toan|chuyen khoan|tra tien|do an|thuc an|giao com|hang lanh|hang nang|cong kenh|bao nhieu kg|gia tri cao|duoc khong|duoc ko|duoc k)\b/.test(q);
    const order = /\b(cach (dat|goi|gui|dung)|lam (sao|the nao)|huong dan|muon gui|gui (mot|1|don|hang)|dat (don|giao|ship|hang|chuyen|nhu)|can (gui|giao)|tao don|goi (ship|giao)|can ship)\b/.test(q);
    const info = [];
    if (when?.outside && !/\b(dong cua|mo cua)\b/.test(q)) {
      info.push(`Lúc ${when.time} là ngoài giờ phục vụ của ${name}. ${first} có thể chọn giờ khác trong khung ${hours} không ạ?`);
    } else if (schedule) {
      info.push(hours
        ? select(`Giờ hoạt động của ${name} là ${hours}${formal ? '.' : ' ạ.'}`, `${name} nhận đơn trong khung giờ ${hours}.`)
        : `${first} muốn gửi hàng vào ngày và giờ nào để ${name} kiểm tra lịch nhận đơn?`);
      if (hours && !price && !special && !duration && !region && !promo && (when || /\b(le|tet|chu nhat|nay|ngay mai|con|khuya|\d{1,2}h\d{0,2})\b/.test(q))) {
        info.push(`${ask} cho biết ${when ? 'điểm lấy và điểm giao' : 'thời điểm và khu vực cần giao'} để kiểm tra khả năng nhận đơn${close}`);
      }
    }
    if (promo) info.push(`${name} cần kiểm tra chương trình và điều kiện áp dụng trước khi xác nhận ưu đãi cho đơn này.`);
    if (region && area) info.push(`${name} phục vụ khu vực ${area}.`);
    if (price && !promo) {
      info.push(pricing ? `Mức phí tham khảo của ${name} là ${pricing}.` :
        select(`Phí giao hàng${area && q.includes(fold(area)) ? ' ở ' + area : ''} cần được kiểm tra theo từng đơn.`, `Để báo đúng phí, ${name} cần biết tuyến giao và loại hàng.`));
    }
    if (duration) info.push('Thời gian giao còn tùy tuyến đường và tình hình nhận đơn thực tế.');
    if (special && !schedule && !price && !duration && !promo) info.push(`${name} cần thêm thông tin để xác nhận có thể hỗ trợ yêu cầu này hay không.`);
    if (price || promo || duration || region || (special && !when?.outside)) {
      info.push(select(
        `${ask} nhắn riêng điểm lấy, điểm giao và loại hàng để ${name} kiểm tra${close}`,
        `${first} cần gửi món gì, từ đâu đến đâu ạ? Vui lòng nhắn riêng thông tin này cho ${name}.`
      ));
    } else if (order && !when?.outside) {
      info.push(select(
        `${first} có thể mở ứng dụng ${name} để đặt giao hàng. Nhập điểm lấy, điểm giao và thông tin người nhận, rồi kiểm tra phí trước khi xác nhận đơn.`,
        `Để gửi hàng, ${you} mở ứng dụng ${name} và điền địa chỉ lấy, địa chỉ giao cùng thông tin người nhận. Nhớ kiểm tra lại chi phí trước khi đặt.`
      ));
      if (phone) info.push(`Nếu cần hướng dẫn thêm, ${you} có thể gọi ${phone}.`);
    }
    if (info.length) {
      if (greet === 'Dạ,') {
        if (!info[0].startsWith(name + ' ')) info[0] = lowerFirst(info[0]);
      }
      return greet + ' ' + parts(...info);
    }
    if (/\b(cam on|cam un|thanks|thank you|da nhan duoc|da nhan roi)\b/.test(q)) {
      return `${name} cảm ơn ${you} đã liên hệ. Chúc ${you} một ngày tốt lành!${fun ? ' 💚' : ''}`;
    }
    const serviceInfo = services && /\b(dich vu|lam gi|gioi thieu|giao gi)\b/.test(q) ? `${name} hỗ trợ ${lowerFirst(services)}${area ? ' tại ' + area : ''}.` : '';
    if (!serviceInfo && typeof input.fallback === 'string' && !/\b(chao|hello|hi|alo|ad oi|shop oi)\b/.test(q)) return input.fallback;
    return parts(`Xin chào ${you}!${fun ? ' 👋' : ''}`, serviceInfo, select(
      `${first} muốn đặt giao hàng, hỏi phí hay kiểm tra đơn đã đặt ạ?`,
      `${name} có thể hỗ trợ gì cho ${you} hôm nay?`
    ));
  }

  globalThis.ryoCopy = { post, reply, ideas };
})();
