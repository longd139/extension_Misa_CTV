// partial-delivery/address-provider.js
// Legacy Vietnamese administrative address provider (pre-07/2025 3-level hierarchy).
// Uses https://provinces.open-api.vn/api/v1/ ONLY (63 provinces -> districts -> wards).
// Never sends MISA credentials, tokens, or customer PII.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PartialDeliveryAddress = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const LEGACY_API_BASE = 'https://provinces.open-api.vn/api/v1';
  const DATASET_VERSION = 'legacy_pre_2025_07';
  const DEFAULT_PROVINCE_CODE = 79; // TP. Hồ Chí Minh (legacy v1)
  const DEFAULT_TIMEOUT_MS = 8000;

  function normalizeVietnameseSearch(str) {
    if (!str) return '';
    return String(str)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'd')
      .toLowerCase()
      .trim();
  }

  function composeFullAddress({ streetAddress, wardName, districtName, provinceName }) {
    return [streetAddress, wardName, districtName, provinceName]
      .map((s) => String(s || '').trim())
      .filter(Boolean)
      .join(', ');
  }

  function createAddressProvider(options) {
    const opts = options || {};
    const fetchFn = opts.fetchFn || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    const transportFn = opts.transportFn || null; // Optional SW proxy: (url) => Promise<json>
    const timeoutMs = Number(opts.timeoutMs || DEFAULT_TIMEOUT_MS);

    const cache = {
      provinces: null,
      districtsByProvince: new Map(), // provinceCode -> { province, districts }
      wardsByDistrict: new Map()      // districtCode -> { district, wards }
    };

    async function fetchJson(url) {
      if (transportFn) {
        return transportFn(url);
      }
      if (!fetchFn) {
        throw new Error('Fetch API không khả dụng.');
      }

      let lastErr = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
        try {
          const res = await fetchFn(url, {
            method: 'GET',
            credentials: 'omit',
            mode: 'cors',
            signal: controller ? controller.signal : undefined
          });
          if (timer) clearTimeout(timer);
          if (!res.ok) {
            throw new Error(`Lỗi tải dữ liệu địa giới (HTTP ${res.status}).`);
          }
          return await res.json();
        } catch (err) {
          if (timer) clearTimeout(timer);
          lastErr = err;
        }
      }
      throw lastErr || new Error('Không thể tải dữ liệu địa giới hành chính.');
    }

    async function getProvinces() {
      if (Array.isArray(cache.provinces) && cache.provinces.length > 0) {
        return cache.provinces;
      }
      const data = await fetchJson(`${LEGACY_API_BASE}/`);
      if (!Array.isArray(data) || data.length === 0) {
        throw new Error('Danh sách Tỉnh/TP từ API không hợp lệ.');
      }
      const list = data
        .filter((p) => p && p.code !== undefined && p.name)
        .map((p) => ({
          code: Number(p.code),
          name: String(p.name).trim(),
          searchKey: normalizeVietnameseSearch(p.name)
        }));
      cache.provinces = list;
      return list;
    }

    async function getDistricts(provinceCode) {
      const pCode = Number(provinceCode);
      if (!Number.isInteger(pCode) || pCode <= 0) {
        throw new Error('Mã Tỉnh/TP không hợp lệ.');
      }
      if (cache.districtsByProvince.has(pCode)) {
        return cache.districtsByProvince.get(pCode);
      }
      const data = await fetchJson(`${LEGACY_API_BASE}/p/${pCode}?depth=2`);
      if (!data || Number(data.code) !== pCode || !Array.isArray(data.districts)) {
        throw new Error('Dữ liệu Quận/Huyện không hợp lệ.');
      }
      const districts = data.districts
        .filter((d) => d && d.code !== undefined && d.name)
        .map((d) => ({
          code: Number(d.code),
          name: String(d.name).trim(),
          provinceCode: pCode,
          searchKey: normalizeVietnameseSearch(d.name)
        }));
      cache.districtsByProvince.set(pCode, districts);
      return districts;
    }

    async function getWards(districtCode) {
      const dCode = Number(districtCode);
      if (!Number.isInteger(dCode) || dCode <= 0) {
        throw new Error('Mã Quận/Huyện không hợp lệ.');
      }
      if (cache.wardsByDistrict.has(dCode)) {
        return cache.wardsByDistrict.get(dCode);
      }
      const data = await fetchJson(`${LEGACY_API_BASE}/d/${dCode}?depth=2`);
      if (!data || Number(data.code) !== dCode || !Array.isArray(data.wards)) {
        throw new Error('Dữ liệu Phường/Xã không hợp lệ.');
      }
      const wards = data.wards
        .filter((w) => w && w.code !== undefined && w.name)
        .map((w) => ({
          code: Number(w.code),
          name: String(w.name).trim(),
          districtCode: dCode,
          searchKey: normalizeVietnameseSearch(w.name)
        }));
      cache.wardsByDistrict.set(dCode, wards);
      return wards;
    }

    function filterItems(items, query) {
      const q = normalizeVietnameseSearch(query);
      if (!q) return items || [];
      return (items || []).filter((item) => (item.searchKey || normalizeVietnameseSearch(item.name)).includes(q));
    }

    return {
      getProvinces,
      getDistricts,
      getWards,
      filterItems
    };
  }

  return {
    LEGACY_API_BASE,
    DATASET_VERSION,
    DEFAULT_PROVINCE_CODE,
    normalizeVietnameseSearch,
    composeFullAddress,
    createAddressProvider
  };
});
