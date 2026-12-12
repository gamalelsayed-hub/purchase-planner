/*
 * محرك الحساب — سياسة Fixed Order Period (Periodic Review / Order-up-to)
 * يعمل في المتصفح (window.Engine) وفي Node (module.exports) للاختبار.
 *
 * الحد الأقصى = المتوسط × (المراجعة + التوصيل)
 *             + Z × الانحراف × √(المراجعة + التوصيل)
 *             + أساس الإضافي × (أشهر إضافية ثابتة + أشهر الفترات الاستثنائية السارية)
 * الطلب = تقريب لأعلى (الحد الأقصى − المخزون − بالطريق) بوحدة الشراء
 */
(function (root) {
  'use strict';

  // ---------- أدوات عامة ----------
  function normUnit(u) {
    return String(u == null ? '' : u)
      .normalize('NFKC')
      .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
      .trim()
      .replace(/\s+(?=\d)/g, '')
      .replace(/\s+/g, ' ')
      .replace(/[ةه](?=$|\s|\d)/g, 'ه')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .toLowerCase();
  }
  function normCode(c) {
    if (c == null) return '';
    if (typeof c === 'number') return String(c);
    return String(c).trim();
  }
  function num(v) {
    if (v == null || v === '') return 0;
    const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/,/g, ''));
    return isFinite(n) ? n : 0;
  }
  function isBlank(v) { return v == null || v === ''; }

  // شهر بصيغة YYYY-MM
  function monthAdd(ym, k) {
    const [y, m] = ym.split('-').map(Number);
    const t = y * 12 + (m - 1) + k;
    const yy = Math.floor(t / 12), mm = (t % 12) + 1;
    return yy + '-' + String(mm).padStart(2, '0');
  }
  function monthLabel(ym) {
    if (!ym) return '';
    const [y, m] = ym.split('-');
    return m + '/' + y;
  }
  function toMonth(v) {
    // يقبل Date أو "2026-10" أو "2026-10-01" أو "10/2026" أو "1/10/2026"
    if (v == null || v === '') return '';
    if (v instanceof Date && !isNaN(v)) return v.getFullYear() + '-' + String(v.getMonth() + 1).padStart(2, '0');
    if (typeof v === 'number' && v > 20000 && v < 80000) { // رقم تاريخ إكسيل
      const d = new Date(Math.round((v - 25569) * 86400000));
      return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');
    }
    const s = String(v).trim();
    let m = s.match(/^(\d{4})[-/](\d{1,2})/);
    if (m) return m[1] + '-' + m[2].padStart(2, '0');
    m = s.match(/^(?:\d{1,2}[-/])?(\d{1,2})[-/](\d{4})$/);
    if (m) return m[2] + '-' + m[1].padStart(2, '0');
    const d = new Date(s);
    if (!isNaN(d)) return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    return '';
  }

  // معكوس التوزيع الطبيعي (Acklam) = NORMSINV
  function normsinv(p) {
    if (!(p > 0 && p < 1)) return 0;
    const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
    const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
    const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
    const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
    const pl = 0.02425, ph = 1 - pl;
    let q, r, x;
    if (p < pl) {
      q = Math.sqrt(-2 * Math.log(p));
      x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    } else if (p <= ph) {
      q = p - 0.5; r = q * q;
      x = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
    } else {
      q = Math.sqrt(-2 * Math.log(1 - p));
      x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    }
    // تحسين بخطوة Halley
    const e = 0.5 * erfc(-x / Math.SQRT2) - p;
    const u = e * Math.sqrt(2 * Math.PI) * Math.exp(x * x / 2);
    return x - u / (1 + x * u / 2);
  }
  function erfc(x) {
    const z = Math.abs(x), t = 1 / (1 + 0.5 * z);
    const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
    return x >= 0 ? r : 2 - r;
  }
  // ROUNDUP(x,0) مع إزالة أخطاء الفاصلة العائمة (إكسيل يقرّب لـ 15 رقم)
  function roundUp(x) {
    const r = Math.round(x * 1e9) / 1e9;
    return r >= 0 ? Math.ceil(r) : -Math.ceil(-r);
  }

  // ---------- الوحدات ----------
  // يرجع معامل التحويل للوحدة الأساسية أو null إذا الوحدة غير معرّفة للصنف
  function unitFactor(item, unit) {
    const u = normUnit(unit);
    if (u === '' || u === normUnit(item.baseUnit)) return 1;
    for (const x of item.units || []) {
      if (normUnit(x.name) === u && num(x.factor) > 0) return num(x.factor);
    }
    return null;
  }
  function purchaseFactor(item) {
    if (!item.purchaseUnit) return 1;
    const f = unitFactor(item, item.purchaseUnit);
    return f || 1;
  }
  function allUnits(item) {
    return [{ name: item.baseUnit, factor: 1 }].concat((item.units || []).filter(u => u.name && num(u.factor) > 0));
  }

  // ---------- الإعدادات الافتراضية ----------
  function defaultSettings() {
    return {
      lastMonth: '',
      stockDate: '',
      reviewPeriod: 1,
      nMonths: 6,
      thrA: 0.8,
      thrB: 0.95,
      extraBasis: 'avg_std', // avg_std = (المتوسط + الانحراف) ، avg = المتوسط فقط
      classifyScope: 'all', // all = كل الأصناف ، active = النشطة فقط
      cashHorizonDays: 60, // أفق الكاش المطلوب (يوم)
      allPoForeign: true, // كل أوامر الشراء استيراد خارجي (بمراحل شحن، وبعملة الاستيراد)
      freshDays: 7, // قائمة المدخلات: البيانات الأسبوعية تعتبر محدثة خلال كم يوم
      shipTransitDays: 30, // مدة الشحن من تاريخ الشحن حتى الوصول (يوم)
      defaultFreeDays: 14, // أيام السماح للحاوية من وصول الميناء حتى تسليمها فارغة (إذا الوكيل ما له مدة خاصة)
      demurrageWarnDays: 3, // تنبيه قبل انتهاء أيام السماح بكم يوم
      costSource: 'stock', // مصدر تكلفة الصنف: 'stock' = تكلفة المخزون (وإلا المرجعية)، 'lastPo' = آخر سعر شراء من أوامر الشراء (وإلا تكلفة المخزون ثم المرجعية)
      poAsTransit: false, // خصم الكمية المتبقية في أوامر الشراء المفتوحة من الطلب كبضاعة بالطريق
      defaultType: 'مصنع',
      defaultLead: 1,
      keepMonths: 24,
      currency: 'ريال',
      companyName: ''
    };
  }
  function defaultClasses() {
    return [
      { code: 'AA', service: 0.95 }, { code: 'AB', service: 0.85 }, { code: 'AC', service: 0.75 },
      { code: 'BA', service: 0.95 }, { code: 'BB', service: 0.75 }, { code: 'BC', service: 0.75 },
      { code: 'CA', service: 0.95 }, { code: 'CB', service: 0.75 }, { code: 'CC', service: 0.75 }
    ];
  }
  function emptyDb() {
    return {
      version: 1,
      settings: defaultSettings(),
      types: [
        { name: 'خارجي', leadTime: 3, extraMonths: 3, note: 'استيراد', currency: 'USD' },
        { name: 'محلي', leadTime: 1, extraMonths: 0, note: '', currency: 'SAR' },
        { name: 'مصنع', leadTime: 1, extraMonths: 0, note: '', currency: 'SAR' }
      ],
      currencies: [{ code: 'SAR', name: 'ريال', rate: 1 }, { code: 'USD', name: 'دولار', rate: 3.75 }],
      po: { orders: {}, imports: [] },
      shipStages: defaultShipStages(),
      parties: [],
      classes: defaultClasses(),
      groups: ['غير مصنف'],
      exceptions: [],
      items: [],
      sales: [],
      stock: { date: '', rows: [] },
      transit: [],
      transitNotes: {}, // تبرير فروق «بالطريق» (رقم الصنف ← { note, by, at })
      adjustments: {},
      archive: [],
      log: []
    };
  }

  // ---------- الفترات الاستثنائية ----------
  function exceptionApplies(ex, item, orderMonth) {
    if (!ex.enabled) return false;
    if (ex.fromMonth && orderMonth < ex.fromMonth) return false;
    if (ex.toMonth && orderMonth > ex.toMonth) return false;
    switch (ex.scope) {
      case 'all': return true;
      case 'type': return item.type === ex.value;
      case 'group': return item.group === ex.value;
      case 'mainItem': return item.mainItem === ex.value;
      case 'item': return (ex.value || '').split(/[,\s،]+/).filter(Boolean).includes(item.code);
      default: return false;
    }
  }

  // ---------- التصنيف ABC ----------
  // نفس منطق الإكسيل: نسبة مجموع الأصناف الأكبر تمامًا ÷ الإجمالي < حد A ⇒ A ...
  function abc(values, inScope, thrA, thrB) {
    const n = values.length;
    let total = 0;
    for (let i = 0; i < n; i++) if (inScope[i]) total += values[i];
    const idx = [];
    for (let i = 0; i < n; i++) if (inScope[i]) idx.push(i);
    idx.sort((a, b) => values[b] - values[a]);
    const out = new Array(n).fill('C');
    let greater = 0, k = 0;
    while (k < idx.length) {
      const v = values[idx[k]];
      let j = k, tieSum = 0;
      while (j < idx.length && values[idx[j]] === v) { tieSum += v; j++; }
      for (let t = k; t < j; t++) {
        const i = idx[t];
        if (v <= 0 || total === 0) { out[i] = 'C'; continue; }
        const share = greater / total;
        out[i] = share < thrA ? 'A' : share < thrB ? 'B' : 'C';
      }
      greater += tieSum; k = j;
    }
    return out;
  }

  // ---------- الحساب الرئيسي ----------
  function compute(db) {
    const s = Object.assign(defaultSettings(), db.settings || {});
    const N = Math.max(1, Math.round(num(s.nMonths)) || 6);
    const lastMonth = s.lastMonth || '';
    const months = [];
    if (lastMonth) for (let k = N - 1; k >= 0; k--) months.push(monthAdd(lastMonth, -k));
    const orderMonth = lastMonth ? monthAdd(lastMonth, 1) : '';
    const monthIndex = new Map(months.map((m, i) => [m, i]));

    const typeMap = new Map((db.types || []).map(t => [t.name, t]));
    const classMap = new Map((db.classes || defaultClasses()).map(c => [c.code, c]));
    const items = db.items || [];
    const itemIdx = new Map();
    items.forEach((it, i) => itemIdx.set(it.code, i));

    const n = items.length;
    const sales = items.map(() => new Array(months.length).fill(0));
    const stockQty = new Array(n).fill(0), stockCostSum = new Array(n).fill(0), stockCostCnt = new Array(n).fill(0);
    const stockRowsCnt = new Array(n).fill(0);
    const transitQty = new Array(n).fill(0), transitRowsCnt = new Array(n).fill(0);
    const issues = []; // {kind, sheet, code, name, unit, msg, severity}
    const rowFlags = items.map(() => ({ salesUnit: false, stockUnit: false, transitUnit: false }));

    // المبيعات
    const monthsSeen = new Set();
    let negSalesRows = 0;
    for (const r of db.sales || []) {
      const mi = monthIndex.get(r.month);
      if (mi === undefined) continue;
      monthsSeen.add(r.month);
      const i = itemIdx.get(r.code);
      if (i === undefined) { issues.push({ kind: 'missingItem', sheet: 'المبيعات', code: r.code, name: r.name, unit: r.unit, severity: 'x' }); continue; }
      const f = unitFactor(items[i], r.unit);
      if (f == null) { rowFlags[i].salesUnit = true; issues.push({ kind: 'unit', sheet: 'المبيعات', code: r.code, name: items[i].name, unit: r.unit, month: r.month, severity: 'x' }); continue; }
      const net = num(r.issued) - num(r.returned);
      if (net < 0) negSalesRows++;
      sales[i][mi] += net * f;
    }
    // المخزون
    for (const r of (db.stock && db.stock.rows) || []) {
      const i = itemIdx.get(r.code);
      if (i === undefined) { issues.push({ kind: 'missingItem', sheet: 'المخزون', code: r.code, name: r.name, unit: r.unit, severity: 'x' }); continue; }
      stockRowsCnt[i]++;
      const f = unitFactor(items[i], r.unit);
      if (f == null) { rowFlags[i].stockUnit = true; issues.push({ kind: 'unit', sheet: 'المخزون', code: r.code, name: items[i].name, unit: r.unit, severity: 'x' }); continue; }
      stockQty[i] += num(r.qty) * f;
      const c = num(r.cost);
      if (c > 0) { stockCostSum[i] += c / f; stockCostCnt[i]++; }
    }
    // بالطريق: الإدخال اليدوي + الكمية المتبقية في أوامر الشراء المفتوحة
    const transitPo = new Array(n).fill(0), transitManual = new Array(n).fill(0), transitLoc = new Array(n).fill(0), transitPoVal = new Array(n).fill(0), transitLocVal = new Array(n).fill(0);
    for (const r of (s.poAsTransit ? openPoLines(db) : [])) {
      const i = itemIdx.get(r.code);
      if (i === undefined) { issues.push({ kind: 'missingItem', sheet: 'أوامر الشراء', code: r.code, name: r.name, unit: r.unit, severity: 'x' }); continue; }
      const f = unitFactor(items[i], r.unit);
      if (f == null) { rowFlags[i].transitUnit = true; issues.push({ kind: 'unit', sheet: 'أوامر الشراء', code: r.code, name: items[i].name, unit: r.unit, severity: 'x' }); continue; }
      transitQty[i] += num(r.qty) * f; transitPo[i] += num(r.qty) * f; if (r.local) { transitLoc[i] += num(r.qty) * f; transitLocVal[i] += num(r.val); } transitPoVal[i] += num(r.val);
    }
    for (const r of db.transit || []) {
      const i = itemIdx.get(r.code);
      if (i === undefined) { issues.push({ kind: 'missingItem', sheet: 'بالطريق', code: r.code, name: r.name, unit: r.unit, severity: 'x' }); continue; }
      transitRowsCnt[i]++;
      const f = unitFactor(items[i], r.unit);
      if (f == null) { rowFlags[i].transitUnit = true; issues.push({ kind: 'unit', sheet: 'بالطريق', code: r.code, name: items[i].name, unit: r.unit, severity: 'x' }); continue; }
      transitQty[i] += num(r.qty) * f; transitManual[i] += num(r.qty) * f;
    }

    // آخر سعر شراء لكل صنف (بالوحدة الأساسية وبعملة الأساس) من أحدث أمر (حسب تاريخ الأمر) له سعر
    const lastPoPrice = new Map(), costSrc = new Array(n).fill(''), orderCost = new Array(n).fill(0), orderSrc = new Array(n).fill('');
    if (s.costSource === 'lastPo') {
      const seen = new Map();
      for (const o of Object.values((db.po && db.po.orders) || {})) {
        const d = o.poDate || o.firstSeen || '', rate = num(o.rate) > 0 ? num(o.rate) : fxRate(db, o.currency);
        for (const l of o.lines || []) {
          const i = itemIdx.get(l.code); if (i === undefined || !(num(l.qty) > 0) || !(num(l.value) > 0)) continue;
          const f = unitFactor(items[i], l.unit); if (f == null) continue;
          const prev = seen.get(l.code); const key = d + '|' + String(o.no).padStart(10, '0');
          if (!prev || key > prev) { seen.set(l.code, key); lastPoPrice.set(l.code, num(l.value) / num(l.qty) * rate / f); }
        }
      }
    }
    // الإحصاءات
    const total6 = new Array(n), avg = new Array(n), std = new Array(n), cost = new Array(n), value6 = new Array(n);
    for (let i = 0; i < n; i++) {
      const xs = sales[i];
      const m = xs.length;
      const sum = xs.reduce((a, b) => a + b, 0);
      const mean = m ? sum / m : 0;
      let v = 0;
      for (const x of xs) v += (x - mean) * (x - mean);
      total6[i] = sum;
      avg[i] = mean;
      std[i] = m > 1 ? Math.sqrt(v / (m - 1)) : 0;
      // التكلفة الدفترية (المخزون ثم المرجعية): للمخزون وبالطريق والحد الأقصى والتصنيف
      if (stockCostCnt[i] > 0) { cost[i] = stockCostSum[i] / stockCostCnt[i]; costSrc[i] = 'تكلفة المخزون'; }
      else { cost[i] = num(items[i].refCost); costSrc[i] = cost[i] > 0 ? 'مرجعية' : ''; }
      // تكلفة الطلب فقط: آخر سعر شراء إذا اخترته وموجود، وإلا نفس الدفترية
      const lp = s.costSource === 'lastPo' ? lastPoPrice.get(items[i].code) : null;
      if (lp > 0) { orderCost[i] = lp; orderSrc[i] = 'آخر سعر شراء'; } else { orderCost[i] = cost[i]; orderSrc[i] = costSrc[i]; }
      value6[i] = Math.max(sum, 0) * cost[i];
    }
    const scope = items.map(it => s.classifyScope === 'active' ? it.active !== false : true);
    const clsQ = abc(total6, scope, num(s.thrA), num(s.thrB));
    const clsV = abc(value6, scope, num(s.thrA), num(s.thrB));

    const review = num(s.reviewPeriod);
    const adj = db.adjustments || {};
    const exceptions = (db.exceptions || []).filter(e => e.enabled);
    const rows = new Array(n);

    for (let i = 0; i < n; i++) {
      const it = items[i];
      const t = typeMap.get(it.type);
      const clsAuto = clsQ[i] + clsV[i];
      const clsManual = !!(it.clsOverride && classMap.has(it.clsOverride));
      const cls = clsManual ? it.clsOverride : clsAuto;
      const clsDef = classMap.get(cls);
      const service = clsDef ? num(clsDef.service) : 0;
      const z = service > 0 && service < 1 ? normsinv(service) : 0;
      const lead = num(it.leadOverride) > 0 ? num(it.leadOverride) : (t ? num(t.leadTime) : num(s.defaultLead) || 1);
      const fixedExtra = !isBlank(it.extraOverride) ? num(it.extraOverride) : (t ? num(t.extraMonths) : 0);
      let excMonths = 0; const excNames = [];
      for (const ex of exceptions) if (exceptionApplies(ex, it, orderMonth)) { excMonths += num(ex.months); excNames.push(ex.name || 'استثنائية'); }
      const extraMonths = fixedExtra + excMonths;
      const cover = review + lead;
      const expected = Math.max(avg[i], 0) * cover;
      const safety = std[i] * z * Math.sqrt(cover);
      const basis = s.extraBasis === 'avg' ? Math.max(avg[i], 0) : Math.max(avg[i] + std[i], 0);
      const extra = basis * extraMonths;
      const maxLevel = expected + safety + extra;
      const available = stockQty[i] + transitQty[i];
      const active = it.active !== false;
      const pf = purchaseFactor(it);
      const needBase = maxLevel - available;
      const hasSales = avg[i] > 0;
      const surplus = active && hasSales ? Math.max(0, -needBase) : 0; // زيادة عن الحد الأقصى (للتصريف) بالوحدة الأساسية — للأصناف النشطة اللي لها مبيعات
      const dead = (!active || !hasSales) && stockQty[i] > 0 ? stockQty[i] : 0; // مخزون راكد: صنف غير نشط أو بدون مبيعات في الفترة (المخزون الفعلي فقط)
      const suggested = active ? Math.max(0, roundUp(needBase / pf)) : 0; // بوحدة الشراء
      const a = adj[it.code] || {};
      const delta = num(a.delta);
      const final = Math.max(0, suggested + delta);
      const finalBase = final * pf;
      const notes = [];
      if (cost[i] === 0) notes.push('بدون تكلفة');
      if (stockQty[i] < 0) notes.push('مخزون سالب');
      if (!t) notes.push('نوع غير معروف');
      if (rowFlags[i].salesUnit) notes.push('وحدة مبيعات غير معرّفة');
      if (rowFlags[i].stockUnit) notes.push('وحدة مخزون غير معرّفة');
      if (rowFlags[i].transitUnit) notes.push('وحدة بالطريق غير معرّفة');
      if (delta !== 0 && !String(a.reason || '').trim()) notes.push('تعديل بدون سبب');
      if (it.autoAdded) notes.push('غير مصنف — مضاف تلقائيًا');
      if (clsManual) notes.push('تصنيف يدوي (التلقائي ' + clsAuto + ')');
      if (excNames.length) notes.push('فترة استثنائية: ' + excNames.join('، '));
      rows[i] = {
        i, code: it.code, name: it.name, baseUnit: it.baseUnit, purchaseUnit: it.purchaseUnit || it.baseUnit, pf,
        group: it.group || '', sub1: it.sub1 || '', sub2: it.sub2 || '', mainItem: it.mainItem || '', type: it.type || '', active,
        autoAdded: !!it.autoAdded,
        sales: sales[i], total: total6[i], avg: avg[i], std: std[i], cost: cost[i], value6: value6[i],
        clsQ: clsQ[i], clsV: clsV[i], cls, clsAuto, clsManual, service, z,
        review, lead, fixedExtra, excMonths, extraMonths, cover,
        expected, safety, extra, maxLevel,
        stock: stockQty[i], transit: transitQty[i], transitPo: transitPo[i], transitManual: transitManual[i], transitLocal: transitLoc[i], transitLocalValue: transitLocVal[i], available,
        stockRows: stockRowsCnt[i], transitRows: transitRowsCnt[i],
        suggested, delta, reason: a.reason || '', final, finalBase,
        costSrc: costSrc[i], orderCost: orderCost[i], orderCostSrc: orderSrc[i], orderValue: finalBase * orderCost[i], stockValue: stockQty[i] * cost[i], surplus, surplusValue: surplus * cost[i], dead, deadValue: dead * cost[i], transitValue: transitPoVal[i] + transitManual[i] * cost[i], maxValue: maxLevel * cost[i],
        coverage: avg[i] > 0 ? available / avg[i] : null,
        coverageAfter: avg[i] > 0 ? (available + finalBase) / avg[i] : null,
        status: !active ? (delta > 0 ? 'موقوف + تعديل' : 'موقوف') : (final > 0 ? 'يطلب' : 'لا يطلب'),
        notes
      };
    }

    // الفحوصات
    const missingMonths = months.filter(m => !monthsSeen.has(m));
    const count = (f) => rows.reduce((a, r) => a + (f(r) ? 1 : 0), 0);
    const stockDup = new Map();
    for (const r of (db.stock && db.stock.rows) || []) stockDup.set(r.code, (stockDup.get(r.code) || 0) + 1);
    const transitDup = new Map();
    for (const r of db.transit || []) transitDup.set(r.code, (transitDup.get(r.code) || 0) + 1);
    const unitIssues = issues.filter(x => x.kind === 'unit');
    const checks = [
      { id: 'months', title: 'أشهر ناقصة في فترة التحليل (يجب ' + N + ' أشهر)', count: missingMonths.length, sev: 'x', where: 'المبيعات — ' + missingMonths.map(monthLabel).join('، '), why: 'شهر ناقص = صفر مبيعات = متوسط أقل وطلب أقل' },
      { id: 'salesUnit', title: 'أسطر مبيعات بوحدة غير معرّفة للصنف', count: unitIssues.filter(x => x.sheet === 'المبيعات').length, sev: 'x', where: 'الأصناف ← وحدات الصنف', why: 'السطر لا يدخل المتوسط — عرّف الوحدة ومعامل التحويل' },
      { id: 'stockUnit', title: 'أسطر مخزون بوحدة غير معرّفة للصنف', count: unitIssues.filter(x => x.sheet === 'المخزون').length, sev: 'x', where: 'الأصناف ← وحدات الصنف', why: 'كمية بوحدة مختلفة (كرتون/حبة) تعطي طلبًا غلطًا' },
      { id: 'transitUnit', title: 'أسطر بالطريق بوحدة غير معرّفة للصنف', count: unitIssues.filter(x => x.sheet === 'بالطريق').length, sev: 'x', where: 'الأصناف ← وحدات الصنف', why: 'الكمية لن تُخصم فيتكرر الطلب' },
      { id: 'missingItem', title: 'أسطر لأصناف غير موجودة في ملف الأصناف', count: issues.filter(x => x.kind === 'missingItem').length, sev: 'x', where: 'تُضاف تلقائيًا عند الاستيراد', why: 'لن تدخل الحساب' },
      { id: 'autoAdded', title: 'أصناف مضافة تلقائيًا «غير مصنف» تحتاج مراجعة', count: count(r => r.autoAdded), sev: 'w', where: 'الأصناف ← فلتر «تحتاج تصنيف»', why: 'النوع والمجموعة افتراضية — فترة التوصيل قد تكون غير صحيحة' },
      { id: 'unknownType', title: 'أصناف بنوع غير معروف', count: count(r => !typeMap.has(r.type)), sev: 'x', where: 'الأصناف ← نوع الصنف', why: 'فترة التوصيل تُفترض ' + (num(s.defaultLead) || 1) + ' شهر' },
      { id: 'noCost', title: 'أصناف نشطة بدون تكلفة', count: count(r => r.active && r.cost === 0), sev: 'w', where: 'الأصناف ← تكلفة مرجعية', why: 'قيمة الطلب والتصنيف بالقيمة يطلعون صفر' },
      { id: 'negStock', title: 'أصناف بمخزون سالب', count: count(r => r.stock < 0), sev: 'w', where: 'المخزون', why: 'خطأ في النظام — يضخم الطلب' },
      { id: 'stockDup', title: 'أصناف مكررة في تقرير المخزون', count: [...stockDup.values()].filter(v => v > 1).length, sev: 'w', where: 'المخزون', why: 'تُجمع كمياتها — تأكد أنها ليست لصقًا مكررًا' },
      { id: 'transitDup', title: 'أصناف بالطريق من أكثر من سطر/مصدر', count: [...transitDup.values()].filter(v => v > 1).length, sev: 'w', where: 'بالطريق', why: 'تتجمع — تأكد أنها أوامر مختلفة' },
      ...(() => { const tc = transitCompare(db, rows).totals; return [
        { id: 'transitQtyGap', title: 'أصناف كمية «بالطريق» في تقرير المشتريات ≠ كمية أوامر الشراء والشحن المفتوحة', count: tc.qtyGapOpen, sev: 'w', where: 'لوحة الطلب ← مقارنة تقييم بالطريق (زر «تبرير» لكل صنف)', why: 'يعني أمر مخصوم مرتين أو ما انخصم (بالطريق يدوي، أو خصم الأوامر مقفل). الفرق المبرَّر بزر ما يُحسب هنا' },
      ]; })(),
      { id: 'localAsForeign', title: 'أوامر محلية (مركز عام) مستوردة كخارجي بعملة أجنبية — أسعارها بالريال لكن معلّمة دولار', count: Object.values((db.po || {}).orders || {}).filter(isLocalLike).length, sev: 'w', where: 'زر «عرض» ← تحويلها لمحلي (بقرارك)', why: 'تضخّم قيم الأوامر وآخر سعر شراء (تنضرب في سعر الدولار). ما عليها شحن ولا سداد' },
      { id: 'transitBoth', title: 'أصناف بالطريق من أمر شراء ومن إدخال يدوي معًا', count: count(r => r.transitPo > 0 && r.transitManual > 0), sev: 'w', where: 'المبيعات والمخزون ← بالطريق', why: 'تأكد أن السطر اليدوي ليس نفس أمر الشراء (يُخصم مرتين)' },
      ...(() => { const ts = trackSummary(db).filter(t => !t.closed); return [
        { id: 'trackLate', title: 'معاملات خارجية متأخرة في مرحلتها (عدّت المدة المتوقعة)', count: ts.filter(t => t.late && (t.status === 'open' || t.containersOpen)).length, sev: 'w', where: 'المعاملات الخارجية ← فلتر «متأخرة»', why: 'تابع مع الجهة المسؤولة عن المرحلة' },
        { id: 'demurrage', title: 'حاويات تجاوزت أيام السماح (غرامة تأخير)', count: ts.reduce((a, t) => a + t.containers.filter(c => c.overdue).length, 0), sev: 'x', where: 'المعاملات الخارجية ← الحاويات', why: 'كل يوم تأخير عليه غرامة من الوكيل — سلّم الحاوية فارغة' },
        { id: 'needTelex', title: 'معاملات ينتظر فيها المخلّص التلكس منّا (NEED TELEX)', count: ts.filter(t => t.needTelex).length, sev: 'w', where: 'المعاملات الخارجية ← فلتر «مطلوب تلكس»', why: 'الشحنة ما تتخلّص بدون التلكس — أرسله للمخلّص' },
        { id: 'demurrageSoon', title: 'حاويات قربت تنتهي أيام السماح', count: ts.reduce((a, t) => a + t.containers.filter(c => c.soon).length, 0), sev: 'w', where: 'المعاملات الخارجية ← الحاويات', why: 'سلّمها فارغة قبل الموعد' }
      ]; })(),
      { id: 'poPending', title: 'أوامر شراء يدوية بانتظار اعتماد مدير المشتريات', count: Object.values((db.po || {}).orders || {}).filter(o => o.pendingApproval).length, sev: 'w', where: 'أوامر الشراء ← الحالة «بانتظار الاعتماد»', why: 'ما تدخل الكاش ولا البضاعة بالطريق قبل الاعتماد' },
      { id: 'poShipLate', title: 'أوامر صادرة تأخر شحنها (عدّت مدة التجهيز بدون بوليصة)', count: poSummary(db).filter(o => o.shipLate).length, sev: 'w', where: 'أوامر الشراء ← فلتر «تأخر الشحن»', why: 'تابع مع المورد، أو علّمه «تم الشحن» إذا صدرت البوليصة' },
      { id: 'poOverdue', title: 'أوامر شراء مفتوحة تجاوزت تاريخ الوصول المتوقع', count: poSummary(db).filter(o => o.status === 'open' && o.daysToEta != null && o.daysToEta < 0).length, sev: 'w', where: 'أوامر الشراء', why: 'حدّث التاريخ المتوقع أو علّمه «وصل المخزون»' },
      { id: 'negSales', title: 'أسطر مبيعات صافيها سالب (مرتجع أكبر من المنصرف)', count: negSalesRows, sev: 'w', where: 'المبيعات', why: 'تقلل المتوسط — تأكد أنها صحيحة' },
      { id: 'adjNoReason', title: 'تعديلات يدوية بدون سبب', count: count(r => r.delta !== 0 && !String(r.reason).trim()), sev: 'x', where: 'قائمة الطلب ← تعديل', why: 'كل تعديل على السياسة لازم يكون له سبب' },
      { id: 'inactiveAdj', title: 'أصناف موقوفة عليها تعديل يدوي', count: count(r => r.status === 'موقوف + تعديل'), sev: 'w', where: 'قائمة الطلب', why: 'صنف موقوف ومطلوب يدويًا — تأكد من القرار' },
      { id: 'noStockDate', title: 'تاريخ رصيد المخزون غير محدد', count: (db.stock && db.stock.date) || s.stockDate ? 0 : 1, sev: 'w', where: 'دورة الشراء الشهري ← المخزون', why: 'للعرض في التقارير' }
    ];
    for (const c of checks) c.ok = c.count === 0;
    const blocking = checks.filter(c => !c.ok && c.sev === 'x').length;
    const warnings = checks.filter(c => !c.ok && c.sev === 'w').length;

    // الملخصات
    const sumBy = (keyFn) => {
      const m = new Map();
      for (const r of rows) {
        const k = keyFn(r);
        if (!m.has(k)) m.set(k, { key: k, items: 0, active: 0, ordered: 0, orderValue: 0, stockValue: 0, transitValue: 0, maxValue: 0 });
        const g = m.get(k);
        g.items++; if (r.active) g.active++; if (r.final > 0) g.ordered++;
        g.orderValue += r.orderValue; g.stockValue += r.stockValue; g.transitValue += r.transitValue; g.transitLocalValue = (g.transitLocalValue || 0) + (r.transitLocalValue || 0); g.maxValue += r.maxValue; g.surplusValue = (g.surplusValue || 0) + r.surplusValue; if (r.surplus > 0) g.surplusItems = (g.surplusItems || 0) + 1; g.deadValue = (g.deadValue || 0) + r.deadValue; if (r.dead > 0) g.deadItems = (g.deadItems || 0) + 1;
      }
      return [...m.values()];
    };
    const totals = sumBy(() => 'الإجمالي')[0] || { items: 0, active: 0, ordered: 0, orderValue: 0, stockValue: 0, transitValue: 0, transitLocalValue: 0, maxValue: 0, surplusValue: 0, surplusItems: 0, deadValue: 0, deadItems: 0 };

    return {
      settings: s, months, orderMonth, rows, issues, checks, blocking, warnings, missingMonths,
      totals,
      byType: sumBy(r => r.type || '—'),
      byClass: sumBy(r => r.cls),
      byGroup: sumBy(r => r.group || '—')
    };
  }

  // ---------- أوامر الشراء ----------
  // فرق كمية: اللي يعتمد عليه تقرير المشتريات (بالطريق) ≠ كمية أوامر الشراء المفتوحة. فرق تقييم: تكلفة الصنف بعيدة عن سعر الشراء (أكثر من 20% وأكثر من 1000)
  const isQtyGap = r => Math.abs(r.qtyDiff) > 0.5;
  const isValGap = r => (r.qtyForeign + r.qtyLocal) > 0 && Math.abs(r.diff) > Math.max(1000, 0.2 * r.valPrice);
  // مقارنة تقييم «بالطريق»: قيمة الكميات بسعر الشراء الفعلي (من الأمر) مقابل تكلفة الصنف (اللي تعتمد عليها اللوحة)
  // الكميات بالوحدة الأساسية. rows = ناتج compute (فيه cost لكل صنف).
  // أمر استُورد كخارجي (عملة أجنبية) وهو في الأصل محلي: مركز التكلفة «مركز عام» وما عليه شحن ولا سداد
  const isLocalLike = o => !o.local && !o.kindManual && /^\s*\d*\s*مركز عام/.test(String(o.costCenter || '')) && !((o.track && (o.track.containers || []).length) || o.blNo || o.shipDate) && !(o.payments || []).length;
  function transitCompare(db, rows) {
    const items = new Map((db.items || []).map(it => [it.code, it])), costOf = new Map((rows || []).map(r => [r.code, r.cost])), repQty = new Map((rows || []).map(r => [r.code, num(r.transit)])), srcOf = new Map((rows || []).map(r => [r.code, r.costSrc || ''])), notes = db.transitNotes || {};
    const g = new Map();
    const get = (code, name, unit) => { if (!g.has(code)) g.set(code, { code, name, unit, qtyForeign: 0, qtyLocal: 0, qtyManual: 0, valPrice: 0, valCost: 0, valCostManual: 0, noFactor: [], orders: new Set() }); return g.get(code); };
    const orders = (db.po && db.po.orders) || {};
    for (const no of Object.keys(orders)) {
      const o = orders[no];
      if (o.status !== 'open' || o.pendingApproval) continue;
      const rate = num(o.rate) > 0 ? num(o.rate) : fxRate(db, o.currency);
      for (const l of o.lines || []) {
        const rem = num(l.remaining); if (!(rem > 0)) continue;
        const it = items.get(l.code); const x = get(l.code, (it && it.name) || l.name, (it && it.baseUnit) || l.unit);
        const f = it ? unitFactor(it, l.unit) : null;
        if (f == null) { x.noFactor.push(l.unit + ' (أمر ' + no + ')'); continue; }
        const bq = rem * f, cost = num(costOf.get(l.code));
        if (o.local) x.qtyLocal += bq; else x.qtyForeign += bq;
        x.valPrice += (num(l.qty) > 0 ? num(l.value) * rem / num(l.qty) : 0) * rate;
        x.valCost += bq * cost; x.orders.add(no);
      }
    }
    for (const r of db.transit || []) {
      const it = items.get(r.code); const x = get(r.code, (it && it.name) || r.name, (it && it.baseUnit) || r.unit);
      const f = it ? unitFactor(it, r.unit) : null; if (f == null) { x.noFactor.push(r.unit + ' (يدوي)'); continue; }
      const bq = num(r.qty) * f; x.qtyManual += bq; x.valCostManual += bq * num(costOf.get(r.code));
    }
    const out = [...g.values()].map(x => {
      const qty = x.qtyForeign + x.qtyLocal, cost = num(costOf.get(x.code));
      const reason = x.noFactor.length ? 'وحدة بلا معامل: ' + [...new Set(x.noFactor.map(v => v.replace(/ \(.*\)$/, '')))].join('، ') : !(cost > 0) ? 'بدون تكلفة في المخزون' : qty > 0 && x.valPrice > 0 && x.valCost > x.valPrice * 1.15 ? 'تكلفة المخزون أعلى من سعر الشراء' : qty > 0 && x.valPrice > 0 && x.valCost < x.valPrice * 0.85 ? 'تكلفة المخزون أقل من سعر الشراء' : '';
      const qtyReport = num(repQty.get(x.code)), qtyDiff = qtyReport - qty, n = notes[x.code] || null;
      return { code: x.code, name: x.name, unit: x.unit, costSrc: srcOf.get(x.code) || '', qtyReport, qtyDiff, note: n ? n.note : '', noted: !!n, qtyForeign: x.qtyForeign, qtyLocal: x.qtyLocal, qtyManual: x.qtyManual, unitPrice: qty > 0 ? x.valPrice / qty : 0, unitCost: cost, valPrice: x.valPrice, valCost: x.valCost, valManual: x.valCostManual, diff: x.valCost - x.valPrice, reason, orders: [...x.orders].join('، ') };
    }).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
    const sum = k => out.reduce((a, r) => a + r[k], 0);
    return { rows: out, totals: { valPrice: sum('valPrice'), valCost: sum('valCost'), valManual: sum('valManual'), diff: sum('diff'), noCost: out.filter(r => !(r.unitCost > 0) && (r.qtyForeign + r.qtyLocal) > 0).length, qtyGap: out.filter(r => isQtyGap(r)).length, valGap: out.filter(r => isValGap(r)).length, qtyGapOpen: out.filter(r => isQtyGap(r) && !r.noted).length, valGapOpen: out.filter(r => isValGap(r) && !r.noted).length, noFactor: out.filter(r => r.reason.startsWith('وحدة بلا')).length } };
  }
  function openPoLines(db) {
    const out = [];
    const orders = (db.po && db.po.orders) || {};
    for (const no of Object.keys(orders)) {
      const o = orders[no];
      if (o.status !== 'open' || o.pendingApproval) continue;
      { const rate = num(o.rate) > 0 ? num(o.rate) : fxRate(db, o.currency); for (const l of o.lines || []) if (num(l.remaining) > 0) out.push({ code: l.code, name: l.name, unit: l.unit, qty: num(l.remaining), source: 'أمر ' + no, local: !!o.local, val: num(l.qty) > 0 ? num(l.value) * num(l.remaining) / num(l.qty) * rate : 0 }); }
    }
    return out;
  }
  function addMonthsDate(iso, months) {
    if (!iso) return '';
    const d = new Date(iso + 'T00:00:00Z');
    if (isNaN(d)) return '';
    const whole = Math.floor(months), frac = months - whole;
    d.setUTCMonth(d.getUTCMonth() + whole);
    if (frac) d.setUTCDate(d.getUTCDate() + Math.round(frac * 30));
    return d.toISOString().slice(0, 10);
  }
  function fxRate(db, cur) {
    const c = (db.currencies || []).find(x => x.code === cur);
    return c ? num(c.rate) || 1 : 1;
  }
  // مدة التوصيل للأمر = أطول فترة توصيل لأصنافه (خاصة بالصنف أو حسب نوعه)
  function poLead(db, o) {
    const items = new Map((db.items || []).map(it => [it.code, it]));
    const types = new Map((db.types || []).map(t => [t.name, t]));
    let lead = 0;
    for (const l of o.lines || []) {
      const it = items.get(l.code); if (!it) continue;
      const t = types.get(it.type);
      lead = Math.max(lead, num(it.leadOverride) > 0 ? num(it.leadOverride) : (t ? num(t.leadTime) : 0));
    }
    if (!lead) {
      // أمر بدون أصناف (من شيت السداد فقط): أطول فترة توصيل للأنواع بنفس عملة الأمر
      for (const t of db.types || []) if (!o.currency || (t.currency || 'SAR') === o.currency) lead = Math.max(lead, num(t.leadTime));
    }
    return lead || num((db.settings || {}).defaultLead) || 1;
  }
  function addDaysDate(iso, days) {
    if (!iso) return '';
    const d = new Date(iso + 'T00:00:00Z'); if (isNaN(d)) return '';
    d.setUTCDate(d.getUTCDate() + Math.round(num(days)));
    return d.toISOString().slice(0, 10);
  }
  const dayDiff = (a, b) => Math.round((new Date(a + 'T00:00:00Z') - new Date(b + 'T00:00:00Z')) / 86400000);
  const maxDate = (a, b) => !a ? b : !b ? a : (a > b ? a : b);
  const baseCode = db => ((db.currencies || [])[0] || {}).code || 'SAR';
  // أمر خارجي = عليه متابعة، أو عملته أجنبية، أو أحد أصنافه من نوع عملته أجنبية
  function isForeign(db, o) {
    if (o.local) return false; // أمر محلي (استيراد منفصل): بدون مراحل شحن
    if (!db.settings || db.settings.allPoForeign !== false) return true;
    if (o.track) return true;
    const base = baseCode(db);
    if (o.currency && o.currency !== base) return true;
    const items = new Map((db.items || []).map(it => [it.code, it])), types = new Map((db.types || []).map(t => [t.name, t]));
    return (o.lines || []).some(l => { const it = items.get(l.code); const t = it && types.get(it.type); return t && t.currency && t.currency !== base; });
  }
  // مدة المرحلة لهذا الأمر: «تجهيز البضاعة» و«في الطريق» من كارت الصنف أولًا، ثم نوع الصنف، ثم إعداد المرحلة.
  // الأمر اللي فيه أكثر من صنف ياخذ الأطول.
  // فهارس الأصناف والأنواع (تُبنى مرة وحدة لكل عملية حساب بدل كل أمر وكل مرحلة)
  let _maps = null;
  function lookupMaps(db) {
    const now = Date.now();
    if (!_maps || _maps.db !== db || _maps.items !== db.items || _maps.n !== (db.items || []).length || now - _maps.at > 1500) {
      _maps = { db, items: db.items, n: (db.items || []).length, at: now };
      _maps.items = db.items; _maps.itemMap = new Map((db.items || []).map(it => [it.code, it])); _maps.typeMap = new Map((db.types || []).map(t => [t.name, t]));
    }
    return { items: _maps.itemMap, types: _maps.typeMap };
  }
  function stageDur(db, o, stage) {
    const role = stage.id === 'prep' ? 'prepDays' : stage.marks === 'shipped' ? 'shipDays' : '';
    const def = num(stage.days);
    if (!role) return def;
    const { items, types } = lookupMaps(db);
    let best = null;
    for (const l of o.lines || []) {
      const it = items.get(l.code); if (!it) continue;
      const t = types.get(it.type);
      const v = it[role] != null && it[role] !== '' ? num(it[role]) : (t && t[role] != null && t[role] !== '' ? num(t[role]) : null);
      if (v != null) best = best == null ? v : Math.max(best, v);
    }
    if (best == null && !(o.lines || []).length) for (const t of db.types || []) if ((t.currency || 'SAR') === (o.currency || 'SAR') && t[role] != null && t[role] !== '') best = Math.max(best || 0, num(t[role]));
    return best != null ? best : def;
  }
  // المرحلة الحالية: المحفوظة، أو ضمنية من الحالة (صادر/تم الشحن/وصل)
  function trackStageIndex(db, o) {
    const st = db.shipStages || [];
    const t = o.track || {};
    if (t.stage) { const i = st.findIndex(x => x.id === t.stage); if (i >= 0) return i; }
    const find = m => st.findIndex(x => x.marks === m);
    if (o.status === 'received') { const i = find('received'); return i >= 0 ? i : st.length - 1; }
    if (o.shipped) { const i = find('shipped'); return i >= 0 ? i : 0; }
    return 0;
  }
  // الخطة التراكمية للأمر: كل مرحلة مخططها = تاريخ الأمر + مجموع مدد المراحل قبلها.
  // الفعلي من سجل التحديثات، والمتوقع للمراحل الباقية ينزاح من آخر تاريخ فعلي (ولا يكون قبل اليوم).
  // الطريقة المعتمدة للحالة الرئيسية:
  //  مشحون = الأمر قدامه مبلغ في «رسوم الشحن» (من تقرير أوامر الشراء)
  //  استلمنا الأوراق = المحاسب علّم «استلمنا الأوراق» — ولا شي غيره (لا المرحلة ولا التلكس ولا المرفقات)
  // مشحون = رسوم شحن في أونكس، أو «مشحون (يدوي)» للشحن على المورد / الرسوم اللي ما انسجلت (الاستيراد ما يلغيها)
  const isShipped = o => num(o.shipping) > 0 || o.shippedManual === true;
  function docsOf(o) { return o.docsManual === 'yes'; }
  function poPlan(db, o, todayIso) {
    const today = todayIso || new Date().toISOString().slice(0, 10);
    const st = db.shipStages || [];
    const t = o.track || {};
    const find = m => st.findIndex(x => x.marks === m);
    const shipIdx = find('shipped'), portIdx = find('port'), recvIdx = find('received'), docsIdx = find('docs');
    const base = o.poDate || o.firstSeen || today;
    const durs = st.map(s => stageDur(db, o, s));
    const planned = []; let acc = 0;
    st.forEach((s, i) => { planned[i] = addDaysDate(base, acc); acc += durs[i]; });
    const actual = st.map(() => '');
    actual[0] = base;
    for (const h of t.history || []) { const i = st.findIndex(x => x.id === h.stage); if (i >= 0 && !actual[i]) actual[i] = h.at; }
    if (shipIdx >= 0 && o.shipped && !actual[shipIdx]) actual[shipIdx] = o.shipDate || o.shippedAt || '';
    if (recvIdx >= 0 && o.status === 'received' && !actual[recvIdx]) actual[recvIdx] = o.receivedAt || '';
    if (portIdx >= 0 && t.portAt && !actual[portIdx]) actual[portIdx] = t.portAt;
    const cur = Math.min(trackStageIndex(db, o), Math.max(0, st.length - 1));
    const anchor = (t.stage && t.stageAt && st[cur] && st[cur].id === t.stage ? t.stageAt : '') || actual[cur] || planned[cur] || base;
    const forecast = st.map((s, i) => i <= cur ? (actual[i] || (i === cur ? anchor : '')) : '');
    for (let j = cur + 1; j < st.length; j++) {
      const prev = j === cur + 1 ? anchor : forecast[j - 1];
      forecast[j] = maxDate(addDaysDate(prev, durs[j - 1]), j === cur + 1 ? today : '');
      if (j === portIdx && t.portEta && cur < portIdx) forecast[j] = maxDate(t.portEta, today);
    }
    const closed = !!t.closed;
    const eta = recvIdx < 0 ? '' : (cur >= recvIdx ? (actual[recvIdx] || anchor) : forecast[recvIdx]);
    const planEta = recvIdx >= 0 ? planned[recvIdx] : '';
    const daysIn = dayDiff(today, anchor);
    const docs = docsOf(o);
    return {
      base, durs, planned, actual, forecast, cur, anchor, daysIn, closed,
      late: !closed && durs[cur] > 0 && daysIn > durs[cur],
      eta, planEta, variance: eta && planEta ? dayDiff(eta, planEta) : null,
      shipPlanned: shipIdx >= 0 ? planned[shipIdx] : '', docs,
      stages: st.map((s, i) => ({ id: s.id, name: s.name, party: s.party || '', dur: durs[i], planned: planned[i], actual: actual[i], forecast: forecast[i], dayFromPo: dayDiff(planned[i], base) }))
    };
  }
  // الوصول المتوقع: الخارجي من الخطة التراكمية، والمحلي من تاريخ الأمر + فترة التوصيل
  // ---------- الخط الناقل وتتبع الشحنة ----------
  // بادئة الحاوية (أول 4 حروف) أو بادئة البوليصة ← الخط الناقل + رابط صفحة التتبع ({n} = رقم الحاوية أو البوليصة)
  const CARRIERS = [
    { id: 'CMA', name: 'CMA CGM', cont: ['ECMU', 'CMAU', 'APZU', 'APHU', 'CGMU'], bl: ['CMDU', 'CMAU', 'APLU'], url: 'https://www.cma-cgm.com/ebusiness/tracking/search?SearchBy=Container&Reference={n}' },
    { id: 'MAERSK', name: 'Maersk', cont: ['MSKU', 'MRKU', 'MAEU', 'MRSU', 'SUDU'], bl: ['MAEU', 'MSKU', 'SEAU', 'SUDU'], url: 'https://www.maersk.com/tracking/{n}' },
    { id: 'MSC', name: 'MSC', cont: ['MSCU', 'MEDU', 'MSDU', 'MSMU', 'MSNU'], bl: ['MEDU', 'MSCU'], url: 'https://www.msc.com/en/track-a-shipment?trackingNumber={n}' },
    { id: 'HAPAG', name: 'Hapag-Lloyd', cont: ['HLCU', 'HLXU', 'HLBU', 'UACU', 'UASU'], bl: ['HLCU'], url: 'https://www.hapag-lloyd.com/en/online-business/track/track-by-container-solution.html?container={n}' },
    { id: 'COSCO', name: 'COSCO', cont: ['COSU', 'CBHU', 'CCLU'], bl: ['COSU', 'COAU'], url: 'https://elines.coscoshipping.com/ebusiness/cargoTracking?trackingType=CONTAINER&number={n}' },
    { id: 'OOCL', name: 'OOCL', cont: ['OOLU', 'OOCU'], bl: ['OOLU'], url: 'https://www.oocl.com/eng/ourservices/eservices/cargotracking/Pages/cargotracking.aspx?ref={n}' },
    { id: 'ONE', name: 'ONE', cont: ['ONEU', 'NYKU', 'MOLU', 'KKFU'], bl: ['ONEY'], url: 'https://ecomm.one-line.com/one-ecom/manage-shipment/cargo-tracking?trakNoParam={n}' },
    { id: 'EVERGREEN', name: 'Evergreen', cont: ['EGHU', 'EMCU', 'EISU', 'EITU', 'EGSU'], bl: ['EGLV'], url: 'https://ct.shipmentlink.com/servlet/TDB1_CargoTracking.do?SEARCH_TYPE=CNTR&NO={n}' },
    { id: 'YANGMING', name: 'Yang Ming', cont: ['YMLU', 'YMMU'], bl: ['YMLU', 'YMJA'], url: 'https://www.yangming.com/e-service/track_trace/track_trace_cargo_tracking.aspx?str={n}' },
    { id: 'ZIM', name: 'ZIM', cont: ['ZIMU', 'ZCSU'], bl: ['ZIMU'], url: 'https://www.zim.com/tools/track-a-shipment?consnumber={n}' },
    { id: 'HMM', name: 'HMM', cont: ['HDMU', 'HMMU'], bl: ['HDMU'], url: 'https://www.hmm21.com/e-service/general/trackNTrace/TrackNTrace.do?numbers={n}' },
    { id: 'PIL', name: 'PIL', cont: ['PCIU'], bl: ['PCIU'], url: 'https://www.pilship.com/en--/120.html?search_type=container&refNo={n}' },
    { id: 'TSL', name: 'TS Lines', cont: ['TSLU'], bl: ['TSLT'], url: 'https://www.tslines.com/en/tracking?no={n}' },
    { id: 'CUL', name: 'China United Lines', cont: ['CULU'], bl: ['CULV'], url: 'https://www.culines.com/en/site/bill?bill={n}' },
    { id: 'KMTC', name: 'KMTC', cont: ['KMTU'], bl: ['KMTC'], url: 'https://www.ekmtc.com/index.html#/cargo-tracking?searchNumber={n}' },
    { id: 'SINOKOR', name: 'Sinokor', cont: ['SKLU', 'SKHU'], bl: ['SNKO'], url: 'https://ebiz.sinokor.co.kr/Tracking?blno={n}' },
    { id: 'ZHONGGU', name: 'Zhonggu (ZGL)', cont: ['ZGXU', 'ZGLU'], bl: ['ZGST'], url: 'https://www.track-trace.com/container?number={n}' },
    { id: 'WANHAI', name: 'Wan Hai', cont: ['WHLU', 'WHSU'], bl: ['WHLC'], url: 'https://www.wanhai.com/views/cargoTrack/CargoTrack.xhtml?no={n}' }
  ];
  const genericTrack = 'https://www.track-trace.com/container?number={n}';
  // الخط الناقل للأمر: يدوي، وإلا من بادئة أول حاوية، وإلا من بادئة البوليصة
  // db.carrierMap = بادئات تعلّمها البرنامج من اختيارك اليدوي ({ 'C:TSSU': 'MSC', 'B:8006': 'MSC' })
  // قائمة الخطوط: من الإعدادات (db.carriers) — تبدأ بالقائمة الجاهزة، وتقدر تعدّلها وتضيف عليها
  const carrierList = db => (db && Array.isArray(db.carriers) && db.carriers.length) ? db.carriers : CARRIERS;
  const carrierById = (id, db) => carrierList(db).find(c => c.id === id) || CARRIERS.find(c => c.id === id) || { id, name: id, cont: [], bl: [], url: '' };
  const prefixesOf = o => ({ cont: [...new Set(((o.track || {}).containers || []).map(c => String(c.no || '').replace(/\s+/g, '').slice(0, 4).toUpperCase()).filter(Boolean))], bl: String(o.blNo || '').replace(/\s+/g, '').toUpperCase().slice(0, 4) });
  function carrierOf(o, db) {
    const t = o.track || {}, map = (db && db.carrierMap) || {}, px = prefixesOf(o), L = carrierList(db);
    const tag = (c, src) => c ? Object.assign({}, c, { src }) : null;
    if (t.carrier) return tag(carrierById(t.carrier, db), 'يدوي');
    const b = L.find(x => px.bl && (x.bl || []).includes(px.bl)); if (b) return tag(b, 'من البوليصة');
    for (const k of px.cont) { const c = L.find(x => (x.cont || []).includes(k)); if (c) return tag(c, 'من الحاوية'); }
    if (px.bl && map['B:' + px.bl]) return tag(carrierById(map['B:' + px.bl], db), 'متعلَّم من البوليصة');
    for (const k of px.cont) if (map['C:' + k]) return tag(carrierById(map['C:' + k], db), 'متعلَّم من الحاوية');
    return null;
  }
  // تجهيز قائمة الخطوط في البيانات + إضافة أي ناقل جديد تلقائيًا:
  // - الخطوط الجاهزة الناقصة تنضاف (إلا اللي حذفتها)، والبادئات المتعلَّمة القديمة (carrierMap) تنتقل للقائمة
  // - أي بوليصة تبدأ بـ 4 حروف ما تنتمي لأي خط ← ناقل جديد باسم البادئة (تعدّل اسمه ورابطه من الإعدادات)
  function syncCarriers(db) {
    const added = [];
    if (!Array.isArray(db.carriers) || !db.carriers.length) db.carriers = CARRIERS.map(c => JSON.parse(JSON.stringify(c)));
    const del = db.carriersDeleted || [];
    CARRIERS.forEach(c => { if (!del.includes(c.id) && !db.carriers.some(x => x.id === c.id)) db.carriers.push(JSON.parse(JSON.stringify(c))); });
    db.carriers.forEach(c => { c.cont = c.cont || []; c.bl = c.bl || []; if (c.url == null) c.url = ''; });
    for (const [k, id] of Object.entries(db.carrierMap || {})) {
      const c = db.carriers.find(x => x.id === id); if (!c) continue;
      const arr = k.startsWith('B:') ? c.bl : c.cont, px = k.slice(2);
      if (!db.carriers.some(x => (k.startsWith('B:') ? x.bl : x.cont).includes(px))) arr.push(px);
    }
    delete db.carrierMap;
    for (const o of Object.values((db.po && db.po.orders) || {})) {
      if (o.track && o.track.carrier) continue;
      const px = prefixesOf(o);
      if (!/^[A-Z]{4}$/.test(px.bl) || del.includes('B:' + px.bl) || carrierOf(o, db)) continue;
      const c = { id: 'N_' + px.bl, name: px.bl, cont: [], bl: [px.bl], url: '', auto: true, addedAt: new Date().toISOString().slice(0, 10) };
      db.carriers.unshift(c); added.push(c.name);
    }
    return added;
  }
  // تعلّم البادئات من اختيارك اليدوي: البادئات المجهولة (أو اللي مع ناقل أضيف تلقائيًا) تنتقل للخط اللي اخترته
  function learnCarrier(db, o, id) {
    syncCarriers(db);
    const c = db.carriers.find(x => x.id === id); if (!c) return [];
    const px = prefixesOf(o), learned = [];
    const take = (k, key) => {
      const owner = db.carriers.find(x => x[key].includes(k));
      if (owner && owner !== c && !owner.auto) return;
      if (owner && owner !== c) owner[key] = owner[key].filter(v => v !== k);
      if (!c[key].includes(k)) { c[key].push(k); learned.push(k); }
    };
    px.cont.forEach(k => take(k, 'cont')); if (px.bl && /^[A-Z0-9]{4}$/.test(px.bl)) take(px.bl, 'bl');
    db.carriers = db.carriers.filter(x => !x.auto || x === c || x.cont.length || x.bl.length);
    return learned;
  }
  const genericUrl = n => n ? genericTrack.replace('{n}', encodeURIComponent(String(n).replace(/\s+/g, ''))) : '';
  function trackUrl(o, contNo, db) {
    const c = carrierOf(o, db), n = contNo || ((o.track || {}).containers || [])[0] && o.track.containers[0].no || o.blNo || '';
    return n ? ((c && c.url) || genericTrack).replace('{n}', encodeURIComponent(String(n).replace(/\s+/g, ''))) : '';
  }
  // الوصول المتوقع (عليه يتحسب الكاش): وصول المنفذ من شيت المخلّص، أو تاريخ الشحن الفعلي (من البوليصة — المحاسب) + مدة الشحن — أيهما أقرب.
  // ما فيه شحن فعلي ← تاريخ تعميد الشحن + مدة الشحن. ما فيه ولا واحد ← الخطة من تاريخ الأمر.
  function arrivalEta(db, o) {
    const T = num((db.settings || {}).shipTransitDays) || 30, t = o.track || {};
    const c = [t.portAt, t.portEta, t.vesselEta, o.shipDate ? addDaysDate(o.shipDate, T) : ''].filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d || ''));
    if (!c.length && o.shipAwardDate) c.push(addDaysDate(o.shipAwardDate, T));
    return c.length ? c.sort()[0] : '';
  }
  // ---------- نقد / أجل ----------
  // شرط الدفع: يدوي على الأمر، وإلا من المورد (الإعدادات)، وإلا نقد
  function payTermOf(db, o) {
    const sup = ((db.supplierTerms || {})[String(o.supplier || '').trim()]) || null;
    if (o.payTerm === 'cash' || o.payTerm === 'credit') return { kind: o.payTerm, days: o.payTerm === 'credit' ? (num(o.payDays) || (sup && num(sup.days)) || 0) : 0, src: 'يدوي' };
    if (sup && (sup.kind === 'cash' || sup.kind === 'credit')) return { kind: sup.kind, days: sup.kind === 'credit' ? num(sup.days) : 0, src: 'المورد' };
    return { kind: 'cash', days: 0, src: 'افتراضي' };
  }
  // تاريخ الاستحقاق (عليه يتحسب الكاش): النقد ← الوصول المتوقع. الأجل ← تاريخ الفاتورة + أيام الأجل، وإلا تاريخ الشحن الفعلي + أيام الأجل،
  // وإلا (لسه ما انشحن) الشحن المتوقع (تعميد الشحن أو الخطة أو الوصول − مدة الشحن) + أيام الأجل
  function dueDateOf(db, o, eta, shipPlanned) {
    const pt = payTermOf(db, o);
    if (pt.kind !== 'credit') return { date: eta || '', base: 'الوصول المتوقع', pt };
    const T = num((db.settings || {}).shipTransitDays) || 30;
    if (o.invoiceDate) return { date: addDaysDate(o.invoiceDate, pt.days), base: 'تاريخ الفاتورة', pt };
    if (o.shipDate) return { date: addDaysDate(o.shipDate, pt.days), base: 'تاريخ الشحن', pt };
    const est = o.shipAwardDate || shipPlanned || (eta ? addDaysDate(eta, -T) : '');
    return { date: est ? addDaysDate(est, pt.days) : '', base: 'شحن متوقع (تقديري)', pt };
  }
  function poAutoEta(db, o, todayIso) {
    const a = arrivalEta(db, o); if (a) return a;
    if ((db.shipStages || []).length && isForeign(db, o)) { const p = poPlan(db, o, todayIso); if (p.eta) return p.eta; }
    return addMonthsDate(o.poDate || o.firstSeen, poLead(db, o));
  }
  // أيام التجهيز المخططة من تاريخ الأمر حتى الشحن (مجموع مدد المراحل قبل «تم الشحن»)
  function poPrepDays(db, o) {
    const st = db.shipStages || [], shipIdx = st.findIndex(x => x.marks === 'shipped');
    if (shipIdx < 0 || !isForeign(db, o)) return 0;
    let d = 0; for (let i = 0; i < shipIdx; i++) d += stageDur(db, o, st[i]);
    return d;
  }
  function poExpectedShip(db, o) { const d = poPrepDays(db, o); return d > 0 ? addDaysDate(o.poDate || o.firstSeen, d) : ''; }
  const stageOf = o => o.status === 'received' ? 'received' : isShipped(o) || docsOf(o) ? 'shipped' : 'issued';
  const STAGE_LABEL = { issued: 'صادر', shipped: 'تم الشحن', received: 'وصل المخزون' };
  // الحالات الرئيسية الأربع (+ بانتظار الاعتماد) — عليها تركّز كل التقارير والفلاتر
  const MAIN_STATUSES = ['بانتظار الاعتماد', 'صادر', 'مشحون — بدون أوراق', 'مشحون — استلمنا الأوراق', 'وصل المستودع'];
  function mainStatusOf(o, docs) {
    if (o.pendingApproval) return 'بانتظار الاعتماد';
    if (o.status === 'received') return 'وصل المستودع';
    if (docs) return 'مشحون — استلمنا الأوراق';
    if (isShipped(o)) return 'مشحون — بدون أوراق';
    return 'صادر';
  }
  function poSummary(db, todayIso) {
    const today = todayIso || new Date().toISOString().slice(0, 10);
    const orders = (db.po && db.po.orders) || {};
    return Object.keys(orders).map(no => {
      const o = orders[no];
      const linesValue = (o.lines || []).reduce((a, l) => a + num(l.value), 0);
      const value = (o.lines && o.lines.length) ? linesValue : num(o.manualValue);
      const remainingValue = (o.lines || []).reduce((a, l) => a + (num(l.qty) > 0 ? num(l.value) * Math.max(0, num(l.remaining)) / num(l.qty) : 0), 0);
      const rate = num(o.rate) > 0 ? num(o.rate) : fxRate(db, o.currency);
      const shipping = num(o.shipping);
      // تكاليف إضافية يدوية (جمارك، تخليص، نقل…) — كل تكلفة بعملتها
      const extrasSar = (o.extraCosts || []).reduce((a, x) => a + num(x.amount) * (num(x.rate) > 0 ? num(x.rate) : fxRate(db, x.currency || o.currency)), 0);
      const extras = rate ? extrasSar / rate : 0;
      const total = value + shipping + extras;
      const totalSar = (value + shipping) * rate + extrasSar;
      const paidSar = (o.payments || []).reduce((a, p) => a + num(p.amount) * (num(p.rate) > 0 ? num(p.rate) : fxRate(db, p.currency || o.currency)), 0);
      const dueSar = o.payClosed ? 0 : Math.max(0, totalSar - paidSar); // «اقفال» في سند الصرف = الأمر مسدد
      const foreign = (db.shipStages || []).length > 0 && isForeign(db, o);
      const plan = foreign ? poPlan(db, o, today) : null;
      const autoEta = arrivalEta(db, o) || (plan && plan.eta ? plan.eta : addMonthsDate(o.poDate || o.firstSeen, poLead(db, o)));
      const eta = o.etaManual && o.eta ? o.eta : autoEta;
      const expShip = plan && o.status === 'open' && !isShipped(o) && !docsOf(o) ? plan.shipPlanned : '';
      const shipLateDays = expShip ? dayDiff(today, expShip) : 0;
      const daysToEta = eta ? dayDiff(eta, today) : null;
      const due = dueDateOf(db, o, eta, plan ? plan.shipPlanned : '');
      const daysToDue = due.date ? dayDiff(due.date, today) : null;
      const payStatus = o.payClosed ? 'مسدد' : totalSar <= 0 ? 'غير محدد' : paidSar <= 0.005 ? 'غير مسدد' : paidSar + 0.5 >= totalSar ? 'مسدد' : 'مسدد جزئيًا';
      const docs = docsOf(o);
      return {
        no, status: o.status, stage: stageOf(o), stageLabel: STAGE_LABEL[stageOf(o)], mainStatus: mainStatusOf(o, docs), pending: !!o.pendingApproval, docs, shippedManual: o.shippedManual === true, foreign,
        blNo: o.blNo || '', shipDate: o.shipDate || '', shipAwardDate: o.shipAwardDate || '', attachments: (o.attachments || []).length, currency: o.currency || 'SAR', rate, value, shipping, extras, extrasSar, total, totalSar, paidSar, dueSar, payStatus,
        remainingValue, lines: (o.lines || []).length, eta, etaManual: !!o.etaManual, daysToEta,
        payTerm: due.pt.kind, payDays: due.pt.days, payTermSrc: due.pt.src, invoiceDate: o.invoiceDate || '', dueDate: due.date, dueBase: due.base, daysToDue, planEta: plan ? plan.planEta : '', variance: plan && !o.etaManual ? plan.variance : (plan && plan.planEta && eta ? dayDiff(eta, plan.planEta) : null),
        agent: o.agent || '', supplier: o.supplier || '',
        firstSeen: o.firstSeen || '', lastSeen: o.lastSeen || '', receivedAt: o.receivedAt || '', receivedBy: o.receivedBy || '', note: o.note || '', poDate: o.poDate || '',
        payments: (o.payments || []).length, flags: o.flags || [], expShip, shipLate: shipLateDays > 0 && !o.pendingApproval, shipLateDays: Math.max(0, shipLateDays)
      };
    });
  }

  // ---------- متابعة المعاملات الخارجية (مراحل أمر الشراء حتى تسليم الحاوية فارغة) ----------
  // كل مرحلة: الاسم، الجهة المسؤولة، المدة المتوقعة (يوم)، والأثر (marks):
  // shipped = «تم الشحن» ، docs = استلمنا الأوراق ، port = وصول الميناء (بداية أيام السماح) ، received = «وصل المخزون» ، final = نهاية المعاملة
  function defaultShipStages() {
    const s = (id, name, party, days, marks) => ({ id, name, party, days, marks: marks || '' });
    return [
      s('issue', 'إصدار أمر الشراء', 'المشتريات', 2),
      s('sent', 'إرسال الأمر للمورد والوكيل', 'المشتريات', 2),
      s('agreed', 'تأكيد الاتفاق على التوريد والأصناف', 'الوكيل', 7),
      s('prep', 'تجهيز البضاعة عند المورد', 'المورد', 45),
      s('freight', 'التفاوض على الشحن (الشركة، القيمة، الموعد)', 'الوكيل', 7),
      s('freightOk', 'تأكيد اتفاق الشحن', 'الوكيل', 3),
      s('shipped', 'تم الشحن — الشحنة في الطريق', 'الوكيل', 30, 'shipped'),
      s('docs', 'استلام الأوراق (بوليصة/تلكس، فاتورة، Packing List)', 'الوكيل', 5, 'docs'),
      s('toClearer', 'إرسال الأوراق للمخلّص', 'المشتريات', 2),
      s('port', 'وصلت الميناء', 'المخلّص', 3, 'port'),
      s('customs', 'التخليص الجمركي', 'المخلّص', 5),
      s('released', 'خروج من الميناء', 'المخلّص', 2),
      s('warehouse', 'وصول المستودع والاستلام', 'المستودع', 3, 'received'),
      s('emptyReturned', 'تسليم الحاوية فارغة للوكيل', 'المخلّص', '', 'final')
    ];
  }
  // تحديث مرحلة الأمر + تطبيق أثرها على الحالة العامة
  function setTrackStage(db, o, stageId, { date, by, note, source } = {}) {
    const st = db.shipStages || [];
    const i = st.findIndex(x => x.id === stageId); if (i < 0) return false;
    const day = date || new Date().toISOString().slice(0, 10);
    o.track = o.track || { history: [], containers: [] };
    o.track.history = o.track.history || [];
    o.track.stage = stageId; o.track.stageAt = day;
    o.track.history.push({ stage: stageId, at: day, by: by || '', note: note || '', source: source || 'manual', ts: new Date().toISOString() });
    const reached = m => { const k = st.findIndex(x => x.marks === m); return k >= 0 && i >= k; };
    if (reached('shipped') && !o.shipped) { o.shipped = true; o.shippedAt = o.shipDate || day; o.shippedBy = 'stage'; }
    if (reached('port') && !o.track.portAt) o.track.portAt = day;
    if (reached('received') && o.status === 'open') { o.status = 'received'; o.receivedAt = day; o.receivedBy = 'stage'; o.receivedNote = st[i].name; }
    o.track.closed = st[i].marks === 'final';
    return true;
  }
  const partyById = (db, id) => (db.parties || []).find(p => p.id === id) || null;
  function trackSummary(db, todayIso, onlyNo) {
    const today = todayIso || new Date().toISOString().slice(0, 10);
    const st = db.shipStages || [];
    const s = db.settings || {};
    const warnDays = num(s.demurrageWarnDays) || 3;
    const recvIdx = st.findIndex(x => x.marks === 'received');
    const orders = (db.po && db.po.orders) || {};
    const shipIdx = st.findIndex(x => x.marks === 'shipped'), portIdx = st.findIndex(x => x.marks === 'port');
    return Object.keys(orders).filter(no => !onlyNo || no === onlyNo).map(no => {
      const o = orders[no], t = o.track || {};
      const plan = poPlan(db, o, today);
      const idx = plan.cur, stage = st[idx] || { name: '—', days: '' };
      // الحاويات وأيام السماح: من وصول الميناء حتى تسليمها فارغة
      const fw = partyById(db, t.forwarder);
      const freeDays = num(t.freeDays) || (fw && num(fw.freeDays)) || num(s.defaultFreeDays) || 14;
      const containers = (t.containers || []).map(c => {
        const start = c.portAt || t.portAt || '';
        const deadline = start ? addDaysDate(start, freeDays) : '';
        const left = deadline && !c.emptyAt ? dayDiff(deadline, today) : null;
        return Object.assign({}, c, { deadline, left, overdue: left != null && left < 0, soon: left != null && left >= 0 && left <= warnDays });
      });
      const openCont = containers.filter(c => !c.emptyAt);
      const minLeft = openCont.filter(c => c.left != null).reduce((m, c) => Math.min(m, c.left), Infinity);
      const group = t.closed ? 'منتهية' : (shipIdx >= 0 && idx < shipIdx) ? 'عند المورد' : (portIdx >= 0 && idx < portIdx) ? 'تحت الشحن' : (recvIdx >= 0 && idx < recvIdx) ? 'عند المخلّص / الميناء' : 'في المستودع';
      return {
        no, stageIdx: idx, stageId: stage.id, stageName: stage.name, party: stage.party || '', since: plan.anchor, daysIn: plan.daysIn, stageDays: plan.durs[idx], late: plan.late, closed: !!t.closed, group,
        mainStatus: mainStatusOf(o, plan.docs), docs: plan.docs, plan, variance: plan.variance,
        forwarder: fw ? fw.name : '', clearer: (partyById(db, t.clearer) || {}).name || '', docType: t.docType || '', blNo: o.blNo || '',
        containers, containersOpen: openCont.length, freeDays, demurrageLeft: isFinite(minLeft) ? minLeft : null,
        demurrageOverdue: openCont.some(c => c.overdue), demurrageSoon: !openCont.some(c => c.overdue) && openCont.some(c => c.soon),
        etaStages: plan.eta, portEta: t.portEta || '', needTelex: !!t.needTelex && !t.closed && o.status === 'open', lastStatus: t.lastStatus || '', clearerInfo: t.clearerInfo || null, history: t.history || [], supplier: o.supplier || '', status: o.status, foreign: isForeign(db, o)
      };
    });
  }

  const Engine = {
    payTermOf, dueDateOf, CARRIERS, carrierList, syncCarriers, learnCarrier, carrierOf, trackUrl, genericUrl, prefixesOf, compute, openPoLines, transitCompare, isLocalLike, poSummary, defaultShipStages, trackStageIndex, setTrackStage, trackSummary, poAutoEta, poPrepDays, poExpectedShip, addDaysDate, stageOf, STAGE_LABEL, poPlan, stageDur, isForeign, MAIN_STATUSES, mainStatusOf, dayDiff, poLead, addMonthsDate, fxRate, normsinv, normUnit, normCode, num, toMonth, monthAdd, monthLabel,
    unitFactor, purchaseFactor, allUnits, emptyDb, defaultSettings, defaultClasses, abc, roundUp, exceptionApplies
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
  else root.Engine = Engine;
})(typeof window !== 'undefined' ? window : globalThis);
