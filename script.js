const QR = (() => {
  const ECC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
  const BLK = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
  const sizeOf = v => v * 4 + 17;
  const modCount = v => {
    let t = (16 * v + 128) * v + 64;
    if (v >= 2) {
      const a = Math.floor(v / 7) + 2;
      t -= (25 * a - 10) * a - 55 + (v >= 7 ? 36 : 0);
    }
    return t;
  };
  const cap = v => Math.floor(modCount(v) / 8) - ECC[v] * BLK[v];
  const gfMul = (x, y) => {
    let r = 0;
    for (let i = 7; i >= 0; i--) {
      r = ((r << 1) ^ ((r >>> 7) * 0x11D)) ^ (((y >>> i) & 1) * x);
    }
    return r;
  };
  function makeData(bytes, v) {
    const bits = [];
    const push = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };
    push(4, 4);
    push(bytes.length, v < 10 ? 8 : 16);
    bytes.forEach(b => push(b, 8));
    push(0, Math.min(4, cap(v) * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    const out = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      out.push(b);
    }
    for (let p = 0xEC; out.length < cap(v); p ^= 0xFD) out.push(p);
    return out;
  }
  function addECC(data, v) {
    const bCnt = BLK[v], eLen = ECC[v], tot = Math.floor(modCount(v) / 8);
    const sBlk = bCnt - (tot % bCnt), sLen = Math.floor(tot / bCnt);
    const div = new Array(eLen).fill(0);
    div[eLen - 1] = 1;
    for (let i = 0, rt = 1; i < eLen; i++, rt = gfMul(rt, 2)) {
      for (let j = 0; j < eLen; j++) {
        div[j] = gfMul(div[j], rt) ^ (j + 1 < eLen ? div[j + 1] : 0);
      }
    }
    const blocks = [];
    for (let i = 0, st = 0; i < bCnt; i++) {
      const len = sLen - eLen + (i < sBlk ? 0 : 1);
      const part = data.slice(st, st += len);
      const rem = new Array(eLen).fill(0);
      part.forEach(b => {
        const f = b ^ rem.shift();
        rem.push(0);
        div.forEach((c, k) => rem[k] ^= gfMul(c, f));
      });
      if (i < sBlk) part.push(0);
      blocks.push(part.concat(rem));
    }
    const res = [];
    for (let i = 0; i < blocks[0].length; i++) {
      blocks.forEach((b, j) => {
        if (i !== sLen - eLen || j >= sBlk) res.push(b[i]);
      });
    }
    return res;
  }
  function create(text) {
    const bytes = Array.from(new TextEncoder().encode(text));
    let v = 1;
    while (v <= 10 && 4 + (v < 10 ? 8 : 16) + bytes.length * 8 > cap(v) * 8) v++;
    if (v > 10) throw new Error("Text too long");
    const sz = sizeOf(v);
    const dark = Array.from({ length: sz }, () => Array(sz).fill(false));
    const resv = Array.from({ length: sz }, () => Array(sz).fill(false));
    const set = (x, y, d) => {
      if (x >= 0 && x < sz && y >= 0 && y < sz) {
        dark[y][x] = d;
        resv[y][x] = true;
      }
    };
    const bit = (val, i) => ((val >>> i) & 1) !== 0;
    for (let i = 0; i < sz; i++) {
      set(6, i, i % 2 === 0);
      set(i, 6, i % 2 === 0);
    }
    [[3, 3], [sz - 4, 3], [3, sz - 4]].forEach(([cx, cy]) => {
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const d = Math.max(Math.abs(dx), Math.abs(dy));
          set(cx + dx, cy + dy, d !== 2 && d !== 4);
        }
      }
    });
    if (v > 1) {
      const cnt = Math.floor(v / 7) + 2;
      const step = Math.ceil((v * 4 + 4) / (cnt * 2 - 2)) * 2;
      const pos = [6];
      for (let p = sz - 7; pos.length < cnt; p -= step) pos.splice(1, 0, p);
      pos.forEach((px, i) => pos.forEach((py, j) => {
        if (!((i === 0 && j === 0) || (i === 0 && j === pos.length - 1) || (i === pos.length - 1 && j === 0))) {
          for (let dy = -2; dy <= 2; dy++) {
            for (let dx = -2; dx <= 2; dx++) {
              set(px + dx, py + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
            }
          }
        }
      }));
    }
    const fmt = mask => {
      let r = mask;
      for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
      const b = ((mask << 10) | r) ^ 0x5412;
      for (let i = 0; i <= 5; i++) set(8, i, bit(b, i));
      set(8, 7, bit(b, 6));
      set(8, 8, bit(b, 7));
      set(7, 8, bit(b, 8));
      for (let i = 9; i < 15; i++) set(14 - i, 8, bit(b, i));
      for (let i = 0; i < 8; i++) set(sz - 1 - i, 8, bit(b, i));
      for (let i = 8; i < 15; i++) set(8, sz - 15 + i, bit(b, i));
      set(8, sz - 8, true);
    };
    fmt(0);
    if (v >= 7) {
      let r = v;
      for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1F25);
      const b = (v << 12) | r;
      for (let i = 0; i < 18; i++) {
        set(sz - 11 + (i % 3), Math.floor(i / 3), bit(b, i));
        set(Math.floor(i / 3), sz - 11 + (i % 3), bit(b, i));
      }
    }
    const finalBytes = addECC(makeData(bytes, v), v);
    let bi = 0;
    for (let r = sz - 1; r >= 1; r -= 2) {
      if (r === 6) r = 5;
      for (let st = 0; st < sz; st++) {
        for (let j = 0; j < 2; j++) {
          const x = r - j;
          const y = ((r + 1) & 2) === 0 ? sz - 1 - st : st;
          if (!resv[y][x] && bi < finalBytes.length * 8) {
            dark[y][x] = bit(finalBytes[bi >>> 3], 7 - (bi & 7));
            bi++;
          }
        }
      }
    }
    const rules = [
      (x, y) => (x + y) % 2 === 0,
      (x, y) => y % 2 === 0,
      (x, y) => x % 3 === 0,
      (x, y) => (x + y) % 3 === 0,
      (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
      (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
      (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0,
      (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0
    ];
    const toggle = m => {
      for (let y = 0; y < sz; y++) {
        for (let x = 0; x < sz; x++) {
          if (!resv[y][x] && rules[m](x, y)) dark[y][x] = !dark[y][x];
        }
      }
    };
    let bestM = 0, bestS = Infinity;
    for (let m = 0; m < 8; m++) {
      toggle(m);
      fmt(m);
      let sc = 0, blk = 0;
      for (let d = 0; d < 2; d++) {
        for (let a = 0; a < sz; a++) {
          let ln = "";
          for (let b = 0; b < sz; b++) ln += (d ? dark[b][a] : dark[a][b]) ? "1" : "0";
          for (let i = 1, run = 1; i < sz; i++) {
            if (ln[i] === ln[i - 1]) {
              run++;
              if (run === 5) sc += 3;
              else if (run > 5) sc++;
            } else run = 1;
          }
          for (let i = 0; i + 11 <= sz; i++) {
            const p = ln.slice(i, i + 11);
            if (p === "10111010000" || p === "00001011101") sc += 40;
          }
        }
      }
      for (let y = 0; y < sz - 1; y++) {
        for (let x = 0; x < sz - 1; x++) {
          if (dark[y][x] === dark[y][x + 1] && dark[y][x] === dark[y + 1][x] && dark[y][x] === dark[y + 1][x + 1]) sc += 3;
        }
      }
      dark.forEach(r => r.forEach(c => { if (c) blk++; }));
      sc += Math.floor(Math.abs((blk * 100) / (sz * sz) - 50) / 5) * 10;
      if (sc < bestS) { bestS = sc; bestM = m; }
      toggle(m);
    }
    toggle(bestM);
    fmt(bestM);
    return { size: sz, dark };
  }
  function toSvg(qr, margin = 2) {
    const full = qr.size + margin * 2;
    let path = "";
    qr.dark.forEach((row, y) => row.forEach((c, x) => {
      if (c) path += `M${x + margin},${y + margin}h1v1h-1z`;
    }));
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full} ${full}" shape-rendering="crispEdges"><rect width="${full}" height="${full}" fill="#fff"/><path d="${path}" fill="#102f50"/></svg>`;
  }
  return { create, toSvg };
})();
const $ = id => document.getElementById(id);
const escapeHtml = text => String(text).replace(/[&<>"']/g, m => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[m]));
const showError = (field, msg = "") => {
  if ($("e-" + field)) $("e-" + field).textContent = msg;
};
const clearAllErrors = () => document.querySelectorAll(".error").forEach(box => box.textContent = "");
const todayText = () => new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
const cleanPhone = raw => "0" + String(raw || "").replace(/[\s-]/g, "").slice(-9);
const cleanName = raw => String(raw || "").trim().replace(/\s+/g, " ");
function initialsAvatar(name, color) {
  const init = name.split(" ").filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="320"><rect width="240" height="320" fill="${color}"/><circle cx="120" cy="125" r="52" fill="rgba(255,255,255,.22)"/><rect x="50" y="195" width="140" height="125" rx="62" fill="rgba(255,255,255,.22)"/><text x="120" y="142" font-family="Arial" font-size="46" font-weight="700" fill="#fff" text-anchor="middle">${init}</text></svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}
const STORAGE_KEY = "bdu_campusid_students";
function makeDemoStudents() {
  const y = new Date().getFullYear();
  return [];
}
function nextStudentId(list) {
  const prefix = `BDU${new Date().getFullYear()}`;
  const highest = list.reduce((max, s) => s.id && s.id.startsWith(prefix) ? Math.max(max, parseInt(s.id.slice(prefix.length), 10) || 0) : max, 0);
  return prefix + String(highest + 1).padStart(4, "0");
}
function saveStudents(list) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    return true;
  } catch (e) {
    return false;
  }
}
function loadStudents() {
  try {
   const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const list = JSON.parse(saved);
      let changed = false;
      list.forEach(s => {
        if (!s.id) {
          s.id = nextStudentId(list);
          changed = true;
        }
      });
      if (changed) saveStudents(list);
      return list;
    }
  } catch (e) { }
  const demo = makeDemoStudents();
  saveStudents(demo);
  return demo;
}
function showCard(student) {
  const field = (lb, vl, cls = "") => `<div class="row"><span class="lb">${lb}</span><span class="vl ${cls}">${escapeHtml(vl)}</span></div>`;
  const qrText = `BDU CampusID\nID: ${student.id}\nName: ${student.name}\nDept: ${student.dept}\nYear: ${student.year}`;
  let qrSvg = "QR code error";
  try {
    qrSvg = QR.toSvg(QR.create(qrText), 1);
  } catch (e) { }
  $("cardFront").innerHTML =
    `<div class="hd"><div class="logo"><img src="bdu.jpg"></div><div><b>ባሕር ዳር ዩኒቨርሲቲ<br>Bahir Dar University</b><small>Student Digital ID Card</small></div></div>` +
    `<div class="bd">` +
    `<div class="ph"><img src="${student.photo}" alt="Photo"><div class="yr">${escapeHtml(student.year)}</div></div>` +
    `<div class="fl">` +
    `${field("Full Name", student.name, "big")}` +
    `${field("Student ID", student.id, "idn")}` +
    `<div class="two2">${field("Sex", student.sex)}${field("Phone", student.phone)}</div>` +
    `${field("Department", student.dept)}` +
    `</div>` +
    `</div>`
  $("cardBack").innerHTML =
    `<div class="bk">` +
    `<div class="qr">${qrSvg}</div>` +
    `<div class="fl">` +
    `${field("Student ID", student.id, "idn")}` +
    `${field("Date Issued", student.issued)}` +
    `<div class="lb" style="margin-top:6px">Scan the QR code to read the student details.</div>` +
    `<div class="sign">Registrar signature</div>` +
    `</div>` +
    `</div>` +
    `<div class="ft">If found, please return to Bahir Dar University</div>`;
  $("empty").style.display = "none";
  $("cardArea").style.display = "block";
  $("cardActions").style.display = "block";
}
function readPhoto(file, done) {
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 240;
      canvas.height = 320;
      const scale = Math.max(240 / img.width, 320 / img.height);
      const w = img.width * scale, h = img.height * scale;
      canvas.getContext("2d").drawImage(img, (240 - w) / 2, (320 - h) / 2, w, h);
      done(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => done(null);
    img.src = reader.result;
  };
  reader.onerror = () => done(null);
  reader.readAsDataURL(file);
}
function setupRegistrationPage() {
  const form = $("studentForm");
  if (!form) return;
  const idBox = $("sid"), preview = $("preview"), photoInput = $("photo");
  const showNextId = () => idBox.value = nextStudentId(loadStudents());
  showNextId();
  try {
    localStorage.setItem("bdu_t", "1");
    localStorage.removeItem("bdu_t");
  } catch (e) {
    idBox.insertAdjacentHTML("afterend", '<div class="error">This browser blocks saving data. Use Live Server or another browser.</div>');
  }
  photoInput.addEventListener("change", () => {
    const file = photoInput.files[0];
    if (file && file.type.startsWith("image/")) {
      preview.src = URL.createObjectURL(file);
      preview.style.display = "block";
    } else {
      preview.style.display = "none";
    }
  });
  form.addEventListener("submit", e => {
    e.preventDefault();
    clearAllErrors();
    const name = cleanName($("name").value);
    const sex = $("sex").value, dept = $("dept").value, year = $("year").value;
    const rawPhone = $("phone").value.replace(/[\s-]/g, "");
    const photoFile = photoInput.files[0];
    let ok = true;
    if (!/^[\p{L}][\p{L}\s.'-]*$/u.test(name) || name.split(" ").length < 2 || name.length > 40) {
      showError("name", "Enter valid first and father's name (letters only, max 40 chars).");
      ok = false;
    }
    if (!sex) { showError("sex", "Please choose a sex."); ok = false; }
    if (!dept) { showError("dept", "Please choose a department."); ok = false; }
    if (!/^(\+251|0)?[79]\d{8}$/.test(rawPhone)) {
      showError("phone", "Enter a valid phone number, e.g. 0911223344.");
      ok = false;
    }
    if (!photoFile || !photoFile.type.startsWith("image/")) {
      showError("photo", "Please upload a valid image file.");
      ok = false;
    }
    if (!ok) return;
    const students = loadStudents();
    const formattedPhone = cleanPhone(rawPhone);
    const dupPhone = students.find(s => cleanPhone(s.phone) === formattedPhone);
    const dupName = students.find(s => cleanName(s.name).toLowerCase() === name.toLowerCase());
    if (dupPhone) {
      showError("phone", `this phone number already registered by ${dupPhone.name} (${dupPhone.id}) `);
      return;
    }
    if (dupName) {
      showError("name", `this name (${dupName.name}) is already registered (${dupName.id})`);
      return;
    }
    readPhoto(photoFile, photoData => {
      if (!photoData) return showError("photo", "This image could not be read.");
      const student = {
        id: nextStudentId(students),
        name, sex, dept, year,
        phone: formattedPhone,
        photo: photoData,
        issued: todayText()
      };
      students.push(student);
      if (!saveStudents(students)) return showError("photo", "Browser storage is full. Delete some students.");
      showCard(student);
      form.reset();
      $("cardPanel").scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });
  form.addEventListener("reset", () => {
    clearAllErrors();
    preview.style.display = "none";
    setTimeout(showNextId, 0);
  });
}
function setupStudentsPage() {  
  const tableBody = $("studentRows");
  if (!tableBody) return;
  const searchBox = $("search");
  function drawTable() {
    const all = loadStudents();
    const q = searchBox.value.trim().toLowerCase();
    const shown = all.filter(s => `${s.name} ${s.id} ${s.dept}`.toLowerCase().includes(q));
    $("count").textContent = all.length;

    if (shown.length === 0) {
      tableBody.innerHTML = '<tr><td colspan="8" class="muted">No students found.</td></tr>';
      return;
    }
    tableBody.innerHTML = shown.map((s, i) =>
      `<tr>` +
      `<td>${i + 1}</td>` +
      `<td><img src="${s.photo}" alt=""></td>` +
      `<td>${escapeHtml(s.name)}</td>` +
      `<td><strong>${escapeHtml(s.id)}</strong></td>` +
      `<td>${escapeHtml(s.dept)}</td>` +
      `<td>${escapeHtml(s.year)}</td>` +
      `<td>${escapeHtml(s.phone)}</td>` +
      `<td><button class="btn blue" type="button" data-view="${escapeHtml(s.id)}">View</button> ` +
      `<button class="btn red" type="button" data-delete="${escapeHtml(s.id)}">Delete</button></td>` +
      `</tr>`
    ).join("");
  }
  tableBody.addEventListener("click", e => {
    const btn = e.target.closest("button");
    if (!btn) return;
    const students = loadStudents();
    if (btn.dataset.view) {
      const st = students.find(s => s.id === btn.dataset.view);
      if (st) {
        showCard(st);
        $("cardPanel").scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }
    if (btn.dataset.delete && confirm("Delete this student record?")) {
      saveStudents(students.filter(s => s.id !== btn.dataset.delete));
      $("cardArea").style.display = "none";
      $("cardActions").style.display = "none";
      $("empty").style.display = "block";
      drawTable();
    }
  });
searchBox.addEventListener("input",drawTable);
$("restore").addEventListener("click",() => {
  const students = loadStudents();
  makeDemoStudents().forEach(d => {
    if (!students.some(s => s.id === d.id)) students.push(d);
  });
  saveStudents(students);
  drawTable();
});
drawTable();
}
document.addEventListener("DOMContentLoaded", () => {
  const printBtn = $("print");
  if (printBtn) printBtn.addEventListener("click", () => window.print());

  const contactForm = $("contactForm");
  if (contactForm) {
    contactForm.addEventListener("submit", e => {
      e.preventDefault();
      $("notice").style.display = "block";
      e.target.reset();
    });
  }
  setupRegistrationPage();
  setupStudentsPage();
});