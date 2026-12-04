// =========================================================================
// 🔔 MODUL WORKLIST PENGINGAT KONTROL (FOLLOW-UP PASIEN) — DINAMIS PER DOKTER
// =========================================================================
(function() {

    // 1. Variabel Privat & Konfigurasi Terpusat (Dinamis)
    let rawDataKontrol = [];

    const PRESET_WAKTU_CONFIG = [
        { key: "hari_ini",     label: "🔴 Mendesak: Jadwal Hari Ini (H-0)",       startOffset: 0,    endOffset: 0 },
        { key: "terlewat",     label: "⚠️ Terlewat / Overdue (Belum Datang)",     startOffset: null, endOffset: -1 },
        { key: "besok",        label: "🟡 Persiapan: Jadwal Besok (H-1)",         startOffset: 1,    endOffset: 1 },
        { key: "minggu_depan", label: "🟢 7 Hari Kedepan",                        startOffset: 0,    endOffset: 7 },
        { key: "bulan_depan",  label: "🟣 1 Bulan Kedepan (30 Hari)",             startOffset: 0,    endOffset: 30 },
        { key: "custom",       label: "📅 Rentang Tanggal Custom",                startOffset: null, endOffset: null },
        { key: "semua",        label: "📋 Semua Jadwal Aktif (Menunggu & Di-WA)", startOffset: null, endOffset: null },
        { key: "selesai",      label: "🔵 Riwayat Kontrol Selesai",               startOffset: null, endOffset: null }
    ];

    const STATUS_BAWAAN = {
        menunggu: { label: "⏳ Menunggu",     bg: "#f39c12" },
        sudah_wa: { label: "✅ Sudah Di-WA",  bg: "#27ae60" },
        selesai:  { label: "🏁 Telah Datang", bg: "#2980b9" }
    };

    const WA_TEMPLATE_CONFIG = {
        mendatang:
            "Halo Kak {namaPasien}, 👋\n\n" +
            "Kami dari *Klinik Anvaya* ingin mengingatkan bahwa jadwal kontrol gigi lanjutan kakak dengan {namaDokter} sudah dekat.\n\n" +
            "Apakah kakak berkenan kami bantu untuk reservasi Tanggal dan Jam kedatangan kontrol selanjutnya? 😊",
        terlewat:
            "Halo Kak {namaPasien}, 👋\n\n" +
            "Kami dari *Klinik Anvaya* ingin menginformasikan bahwa jadwal kontrol gigi lanjutan kakak dengan {namaDokter} pada *{tanggalIndo}* telah terlewat.\n\n" +
            "Agar perawatan gigi kakak tetap terjaga optimal, apakah kakak berkenan kami bantu untuk menjadwalkan ulang (reschedule) Tanggal dan Jam kedatangan kontrol selanjutnya? 😊"
    };

    const AKSI_WORKLIST_CONFIG = {
        hubungiWa: {
            label: "📲 Hubungi via WA",
            tooltip: "Hubungi pasien via WhatsApp (otomatis ubah status menjadi Sudah Di-WA)"
        },
        tutupJadwal: {
            label: "✔️ Tutup Jadwal",
            tooltip: "Tutup jadwal kontrol secara manual (khusus dokter pengganti / pasien batal kontrol)",
            konfirmasi:
                "Tutup jadwal kontrol atas nama \"{namaPasien}\"{infoDokter} dan pindahkan ke Riwayat Selesai?\n\n" +
                "• Gunakan tombol ini HANYA jika pasien dialihkan ke dokter pengganti, batal kontrol, atau sudah datang.\n" +
                "• Jika baru selesai mengirim WhatsApp, klik BATAL (status sudah otomatis tercatat Di-WA)."
        },
        sudahSelesai: {
            label: "✔️ Selesai"
        }
    };

    // =====================================================================
    // HELPER DINAMIS (TANGGAL, DOKTER, STATUS, KEAMANAN STRING & KOLOM)
    // =====================================================================
    function formatYMD(d) {
        let month = '' + (d.getMonth() + 1);
        let day = '' + d.getDate();
        let year = d.getFullYear();
        if (month.length < 2) month = '0' + month;
        if (day.length < 2) day = '0' + day;
        return [year, month, day].join('-');
    }

    function tambahHari(baseDate, offsetHari) {
        const d = new Date(baseDate.getTime());
        d.setDate(d.getDate() + offsetHari);
        return formatYMD(d);
    }

    function hitungSelisihHari(tglStr, baseDate) {
        const parts = String(tglStr || "").split("-");
        if (parts.length !== 3) return 0;
        const tglTarget = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
        const tglHariIni = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());
        return Math.round((tglHariIni - tglTarget) / 86400000);
    }

    function formatTanggalIndo(tglStr) {
        const parts = String(tglStr || "").split("-");
        if (parts.length !== 3) return tglStr || "-";
        const bulanIndo = [
            "Januari", "Februari", "Maret", "April", "Mei", "Juni",
            "Juli", "Agustus", "September", "Oktober", "November", "Desember"
        ];
        const blnIdx = Number(parts[1]) - 1;
        const tgl = Number(parts[2]);
        if (isNaN(blnIdx) || blnIdx < 0 || blnIdx > 11 || isNaN(tgl)) return tglStr;
        return `${tgl} ${bulanIndo[blnIdx]} ${parts[0]}`;
    }

    function formatInfoDokter(namaDokter) {
        const bersih = String(namaDokter || "").replace(/👨‍⚕️|👩‍⚕️/g, "").trim();
        const low = bersih.toLowerCase();
        if (!bersih || bersih === "-" || low === "undefined" || low === "dokter kami" || low === "dokter") {
            return { key: "__tidak_diketahui__", tampil: "-", untukWa: "Dokter" };
        }
        const denganGelar = !low.startsWith("dr") ? `drg. ${bersih}` : bersih;
        return { key: denganGelar.toLowerCase(), tampil: denganGelar, untukWa: denganGelar };
    }

    function buatPesanWaKontrol(namaPasien, drTeks, tanggal) {
        const hariTerlambat = tanggal ? hitungSelisihHari(tanggal, new Date()) : 0;
        const tipeTemplate = hariTerlambat > 0 ? "terlewat" : "mendatang";
        const template = WA_TEMPLATE_CONFIG[tipeTemplate] || WA_TEMPLATE_CONFIG.mendatang;

        const dataPlaceholder = {
            namaPasien: namaPasien || "",
            namaDokter: drTeks || "Dokter",
            tanggalIndo: formatTanggalIndo(tanggal),
            hariTerlambat: String(Math.max(0, hariTerlambat))
        };

        return template.replace(/\{(\w+)\}/g, (_, key) => dataPlaceholder[key] ?? "");
    }

    function getJumlahKolom() {
        const thList = document.querySelectorAll('#pengingatKontrol thead th');
        return thList.length > 0 ? thList.length : 8;
    }

    function normalizeStatusKey(statusText) {
        const s = (statusText || "Menunggu").toString().trim().toLowerCase();
        if (s === "telah datang (selesai)" || s.includes("telah datang") || s === "selesai") return "selesai";
        if (s === "menunggu" || s === "") return "menunggu";
        if (s.includes("wa") || s.includes("dihubungi")) return "sudah_wa";
        return s;
    }

    function escapeJsAttr(val) {
        return String(val ?? "")
            .replace(/\\/g, "\\\\")
            .replace(/'/g, "\\'")
            .replace(/"/g, "&quot;")
            .replace(/(\r\n|\n|\r)/gm, "\\n");
    }

    function escapeHtml(val) {
        return String(val ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    // Membangun opsi dropdown preset waktu, dokter, & status secara dinamis
    function inisialisasiDropdownPreset() {
        const selectWaktu = document.getElementById('filterWaktuKontrol');
        if (!selectWaktu) return;

        const nilaiSekarang = selectWaktu.value || "hari_ini";
        selectWaktu.innerHTML = PRESET_WAKTU_CONFIG
            .map(p => `<option value="${p.key}">${p.label}</option>`)
            .join("");
        selectWaktu.value = PRESET_WAKTU_CONFIG.some(p => p.key === nilaiSekarang) ? nilaiSekarang : "hari_ini";
    }

    function sinkronDropdownDokterDinamis() {
        const selectDokter = document.getElementById('filterDokterKontrol');
        if (!selectDokter) return;

        const nilaiSekarang = selectDokter.value || "semua";
        const dokterMap = new Map();

        rawDataKontrol.forEach(item => {
            const info = formatInfoDokter(item.namaDokter);
            if (info.key !== "__tidak_diketahui__" && !dokterMap.has(info.key)) {
                dokterMap.set(info.key, info.tampil);
            }
        });

        const sortedDokter = Array.from(dokterMap.entries()).sort((a, b) => a[1].localeCompare(b[1], 'id'));
        const adaBelumTercatat = rawDataKontrol.some(item => formatInfoDokter(item.namaDokter).key === "__tidak_diketahui__");

        let opsiHtml = `<option value="semua">👨‍⚕️ Semua Dokter</option>`;
        sortedDokter.forEach(([key, label]) => {
            opsiHtml += `<option value="${escapeHtml(key)}">${escapeHtml(label)}</option>`;
        });
        if (adaBelumTercatat) {
            opsiHtml += `<option value="__tidak_diketahui__">❓ Dokter Belum Tercatat</option>`;
        }

        selectDokter.innerHTML = opsiHtml;
        const masihAda = Array.from(selectDokter.options).some(opt => opt.value === nilaiSekarang);
        selectDokter.value = masihAda ? nilaiSekarang : "semua";
    }

    function sinkronDropdownStatusDinamis() {
        const selectStatus = document.getElementById('filterStatusKontrol');
        if (!selectStatus) return;

        const nilaiSekarang = selectStatus.value || "semua";
        const opsiMap = new Map([
            ["semua", "📋 Semua Status"],
            ["menunggu", STATUS_BAWAAN.menunggu.label],
            ["sudah_wa", STATUS_BAWAAN.sudah_wa.label]
        ]);

        rawDataKontrol.forEach(item => {
            const key = normalizeStatusKey(item.status);
            if (key !== "selesai" && !opsiMap.has(key)) {
                opsiMap.set(key, `🏷️ ${(item.status || "").trim()}`);
            }
        });

        selectStatus.innerHTML = Array.from(opsiMap.entries())
            .map(([val, label]) => `<option value="${val}">${escapeHtml(label)}</option>`)
            .join("");

        selectStatus.value = opsiMap.has(nilaiSekarang) ? nilaiSekarang : "semua";
    }

    function sinkronInputTanggalDariPreset(paksaTimpaCustom) {
        const selectWaktu = document.getElementById('filterWaktuKontrol');
        const inputMulai = document.getElementById('filterTglMulaiKontrol');
        const inputAkhir = document.getElementById('filterTglAkhirKontrol');
        if (!selectWaktu || !inputMulai || !inputAkhir) return;

        const presetKey = selectWaktu.value || "hari_ini";
        const preset = PRESET_WAKTU_CONFIG.find(p => p.key === presetKey);
        const hariIni = new Date();

        if (preset && (preset.startOffset !== null || preset.endOffset !== null)) {
            inputMulai.value = preset.startOffset !== null ? tambahHari(hariIni, preset.startOffset) : "";
            inputAkhir.value = preset.endOffset !== null ? tambahHari(hariIni, preset.endOffset) : "";
        } else if (presetKey === "custom") {
            if (paksaTimpaCustom && !inputMulai.value && !inputAkhir.value) {
                inputMulai.value = tambahHari(hariIni, 0);
                inputAkhir.value = tambahHari(hariIni, 30);
            }
        } else {
            inputMulai.value = "";
            inputAkhir.value = "";
        }
    }

    window.onUbahPresetWaktuKontrol = function() {
        sinkronInputTanggalDariPreset(true);
        window.renderTabelPengingat();
    };

    window.onUbahTanggalManualKontrol = function() {
        const selectWaktu = document.getElementById('filterWaktuKontrol');
        if (selectWaktu && selectWaktu.value !== "selesai") {
            selectWaktu.value = "custom";
        }
        window.renderTabelPengingat();
    };

    // =====================================================================
    // 2. FUNGSI PENARIKAN DATA DARI SERVER
    // =====================================================================
    window.muatDataPengingat = function() {
        const tbody = document.getElementById('tabelPengingatBody');
        const ringkasanEl = document.getElementById('ringkasanWorklistKontrol');
        const colCount = getJumlahKolom();

        inisialisasiDropdownPreset();
        const selectWaktu = document.getElementById('filterWaktuKontrol');
        const inputMulai = document.getElementById('filterTglMulaiKontrol');
        const inputAkhir = document.getElementById('filterTglAkhirKontrol');
        if (selectWaktu && selectWaktu.value !== "custom" && selectWaktu.value !== "semua" && selectWaktu.value !== "selesai" && inputMulai && inputAkhir && !inputMulai.value && !inputAkhir.value) {
            sinkronInputTanggalDariPreset(false);
        }

        if (tbody) {
            tbody.innerHTML = `<tr><td colspan="${colCount}" style="text-align:center;">Menarik data dari server... ⏳</td></tr>`;
        }
        if (ringkasanEl) ringkasanEl.innerHTML = "";

        fetch(WEB_APP_URL, {
            method: "POST",
            body: JSON.stringify({ action: "getJadwalKontrol" })
        })
        .then(res => res.json())
        .then(res => {
            if (res.result === "success") {
                rawDataKontrol = res.data || [];
                sinkronDropdownDokterDinamis();
                sinkronDropdownStatusDinamis();
                window.renderTabelPengingat();
            } else {
                if (tbody) tbody.innerHTML = `<tr><td colspan="${colCount}" style="text-align:center; color:red;">Gagal: ${escapeHtml(res.message)}</td></tr>`;
            }
        })
        .catch(err => {
            console.error("Error muat pengingat:", err);
            if (tbody) tbody.innerHTML = `<tr><td colspan="${colCount}" style="text-align:center; color:red;">Koneksi jaringan terputus.</td></tr>`;
        });
    };

    // =====================================================================
    // 3. FUNGSI PERENDER TABEL (FILTER TANGGAL + DOKTER + STATUS)
    // =====================================================================
    window.renderTabelPengingat = function() {
        const filterWaktuEl = document.getElementById('filterWaktuKontrol');
        const filterDokterEl = document.getElementById('filterDokterKontrol');
        const filterStatusEl = document.getElementById('filterStatusKontrol');
        const inputMulaiEl = document.getElementById('filterTglMulaiKontrol');
        const inputAkhirEl = document.getElementById('filterTglAkhirKontrol');
        const ringkasanEl = document.getElementById('ringkasanWorklistKontrol');
        const tbody = document.getElementById('tabelPengingatBody');

        if (!tbody) return;

        const colCount = getJumlahKolom();
        const filterWaktu = filterWaktuEl ? filterWaktuEl.value : "semua";
        const filterDokter = filterDokterEl ? filterDokterEl.value : "semua";
        const isModeSelesai = filterWaktu === "selesai";

        // Pengaman UX: Nonaktifkan filter status saat mode Riwayat Selesai
        if (filterStatusEl) {
            if (isModeSelesai) {
                filterStatusEl.value = "semua";
                filterStatusEl.disabled = true;
                filterStatusEl.style.opacity = "0.6";
                filterStatusEl.style.cursor = "not-allowed";
            } else {
                filterStatusEl.disabled = false;
                filterStatusEl.style.opacity = "1";
                filterStatusEl.style.cursor = "pointer";
            }
        }
        const filterStatus = (filterStatusEl && !isModeSelesai) ? filterStatusEl.value : "semua";

        const hariIni = new Date();
        const strHariIni = formatYMD(hariIni);

        let tglMulai = inputMulaiEl ? inputMulaiEl.value.trim() : "";
        let tglAkhir = inputAkhirEl ? inputAkhirEl.value.trim() : "";

        const presetAktif = PRESET_WAKTU_CONFIG.find(p => p.key === filterWaktu);
        if (presetAktif && (presetAktif.startOffset !== null || presetAktif.endOffset !== null)) {
            if (presetAktif.startOffset !== null && !tglMulai) {
                tglMulai = tambahHari(hariIni, presetAktif.startOffset);
                if (inputMulaiEl) inputMulaiEl.value = tglMulai;
            }
            if (presetAktif.endOffset !== null && !tglAkhir) {
                tglAkhir = tambahHari(hariIni, presetAktif.endOffset);
                if (inputAkhirEl) inputAkhirEl.value = tglAkhir;
            }
        }

        if (tglMulai && tglAkhir && tglMulai > tglAkhir) {
            if (ringkasanEl) ringkasanEl.innerHTML = "";
            tbody.innerHTML = `<tr><td colspan="${colCount}" style="text-align:center; color:#c0392b; padding:25px;">⚠️ <b>Rentang tanggal tidak valid:</b> "Dari Tanggal" (${tglMulai}) lebih besar dari "Sampai Tanggal" (${tglAkhir}).</td></tr>`;
            return;
        }

        // Tahap 1: Filter berdasarkan Waktu + Dokter + Mode Selesai
        let dataSesuaiWaktuDokter = rawDataKontrol.filter(item => {
            const statusKey = normalizeStatusKey(item.status);
            const isSelesai = statusKey === "selesai";

            if (isModeSelesai && !isSelesai) return false;
            if (!isModeSelesai && isSelesai) return false;

            const tglItem = (item.tanggal || "").toString().trim();
            if (tglMulai && tglItem < tglMulai) return false;
            if (tglAkhir && tglItem > tglAkhir) return false;

            if (filterDokter !== "semua") {
                const infoDok = formatInfoDokter(item.namaDokter);
                if (infoDok.key !== filterDokter) return false;
            }

            return true;
        });

        // Tahap 2: Filter berdasarkan Status WA (Kombinasi AND)
        let dataTerfilter = dataSesuaiWaktuDokter.filter(item => {
            if (isModeSelesai || filterStatus === "semua") return true;
            return normalizeStatusKey(item.status) === filterStatus;
        });

        // Update Bar Ringkasan Real-Time
        if (ringkasanEl) {
            const jmlMenunggu = dataSesuaiWaktuDokter.filter(i => normalizeStatusKey(i.status) === "menunggu").length;
            const jmlSudahWa = dataSesuaiWaktuDokter.filter(i => normalizeStatusKey(i.status) === "sudah_wa").length;
            const infoRentang = (tglMulai && tglAkhir)
                ? `(${tglMulai === tglAkhir ? tglMulai : `${tglMulai} s/d ${tglAkhir}`})`
                : (tglMulai ? `(mulai ${tglMulai})` : (tglAkhir ? `(s/d ${tglAkhir})` : `(semua tanggal)`));

            if (isModeSelesai) {
                ringkasanEl.innerHTML = `<span>Menampilkan <b>${dataTerfilter.length}</b> riwayat kontrol selesai ${infoRentang}</span>`;
            } else {
                ringkasanEl.innerHTML = `
                    <span>Menampilkan <b>${dataTerfilter.length}</b> dari <b>${dataSesuaiWaktuDokter.length}</b> jadwal ${infoRentang}</span>
                    <span style="background:#fef5e7; color:#b9770e; padding:3px 10px; border-radius:12px; font-weight:bold;">⏳ Menunggu: ${jmlMenunggu}</span>
                    <span style="background:#eafaf1; color:#1e8449; padding:3px 10px; border-radius:12px; font-weight:bold;">✅ Sudah Di-WA: ${jmlSudahWa}</span>
                `;
            }
        }

        if (dataTerfilter.length === 0) {
            let pesanKosong = isModeSelesai
                ? '📭 Belum ada riwayat pasien kontrol yang selesai untuk kombinasi filter ini.'
                : '🎉 Yeay! Tidak ada tugas pengingat kontrol untuk kombinasi filter ini.';
            tbody.innerHTML = `<tr><td colspan="${colCount}" style="text-align:center; color:#7f8c8d; padding:30px;">${pesanKosong}</td></tr>`;
            return;
        }

        let html = "";
        dataTerfilter.forEach(item => {
            const statusKey = normalizeStatusKey(item.status);
            const infoDok = formatInfoDokter(item.namaDokter);
            const hariTerlambat = (!isModeSelesai && item.tanggal && item.tanggal < strHariIni)
                ? hitungSelisihHari(item.tanggal, hariIni)
                : 0;
            const bgRow = isModeSelesai
                ? "transparent"
                : (item.tanggal === strHariIni ? "#fff3cd" : (hariTerlambat > 0 ? "#fdecea" : "transparent"));
            const labelTerlambat = hariTerlambat > 0
                ? `<br><span style="font-size:10px; font-weight:normal; color:#c0392b;">Lewat ${hariTerlambat} hari</span>`
                : "";

            let badgeStatus, tombolAksi;
            if (statusKey === "selesai") {
                badgeStatus = `<span style="background:${STATUS_BAWAAN.selesai.bg}; color:#fff; padding:4px 8px; border-radius:12px; font-size:11px; font-weight:bold;">${STATUS_BAWAAN.selesai.label}</span>`;
                tombolAksi = `<button disabled style="background:#bdc3c7; color:#fff; border:none; padding:6px 12px; border-radius:4px; font-size:12px; font-weight:bold; cursor:not-allowed;">✔️ Selesai</button>`;
            } else {
                if (statusKey === "menunggu") {
                    badgeStatus = `<span style="background:${STATUS_BAWAAN.menunggu.bg}; color:#fff; padding:4px 8px; border-radius:12px; font-size:11px; font-weight:bold;">${STATUS_BAWAAN.menunggu.label}</span>`;
                } else if (statusKey === "sudah_wa") {
                    badgeStatus = `<span style="background:${STATUS_BAWAAN.sudah_wa.bg}; color:#fff; padding:4px 8px; border-radius:12px; font-size:11px; font-weight:bold;">✅ Di-WA</span>`;
                } else {
                    badgeStatus = `<span style="background:#7f8c8d; color:#fff; padding:4px 8px; border-radius:12px; font-size:11px; font-weight:bold;">${escapeHtml(item.status)}</span>`;
                }

                const amanWa = escapeJsAttr(item.noWA || "");
                const amanNama = escapeJsAttr(item.namaPasien || "");
                const amanTanggal = escapeJsAttr(item.tanggal || "");
                const amanPesan = escapeJsAttr(item.pesan || "");
                const amanDokter = escapeJsAttr(item.namaDokter || "");
                const amanDokterTampil = escapeJsAttr(infoDok.tampil);

                tombolAksi = `
                    <div style="display:inline-flex; gap:6px; justify-content:center; align-items:center; flex-wrap:nowrap;">
                        <button type="button" onclick="window.kirimWaKontrol('${amanWa}', '${amanNama}', '${amanTanggal}', '${amanPesan}', ${item.row}, '${amanDokter}')" style="background:#25D366; color:white; border:none; padding:6px 10px; border-radius:4px; cursor:pointer; font-size:12px; font-weight:bold; white-space:nowrap; box-shadow: 0 2px 4px rgba(0,0,0,0.1);" title="${escapeHtml(AKSI_WORKLIST_CONFIG.hubungiWa.tooltip)}">${escapeHtml(AKSI_WORKLIST_CONFIG.hubungiWa.label)}</button>
                        <button type="button" onclick="window.tandaiSelesaiKontrol(${item.row}, '${amanNama}', '${amanDokterTampil}')" style="background:#34495e; color:white; border:none; padding:6px 10px; border-radius:4px; cursor:pointer; font-size:12px; font-weight:bold; white-space:nowrap; box-shadow: 0 2px 4px rgba(0,0,0,0.1);" title="${escapeHtml(AKSI_WORKLIST_CONFIG.tutupJadwal.tooltip)}">${escapeHtml(AKSI_WORKLIST_CONFIG.tutupJadwal.label)}</button>
                    </div>
                `;
            }

            const pesanTabel = escapeHtml(item.pesan || "").replace(/\n/g, '<br>');

            html += `
                <tr style="background-color: ${bgRow}; transition: 0.3s;">
                    <td style="font-weight:bold; color:#c0392b; white-space:nowrap;">${escapeHtml(item.tanggal || "-")}${labelTerlambat}</td>
                    <td style="white-space:nowrap;">${escapeHtml(item.noRM || "-")}</td>
                    <td style="font-weight:bold; color:#2c3e50;">${escapeHtml(item.namaPasien || "-")}</td>
                    <td style="font-weight:600; color:#2980b9; white-space:nowrap;">${escapeHtml(infoDok.tampil)}</td>
                    <td style="white-space:nowrap;">${escapeHtml(item.noWA || "-")}</td>
                    <td style="color:#555;"><small>${pesanTabel}</small></td>
                    <td style="text-align:center;">${badgeStatus}</td>
                    <td style="text-align:center;">${tombolAksi}</td>
                </tr>
            `;
        });

        tbody.innerHTML = html;
    };

    // =====================================================================
    // 4. EKSEKUTOR MAGIC WHATSAPP & UPDATE STATUS
    // =====================================================================
    window.kirimWaKontrol = function(noWA, namaPasien, tanggal, pesan, rowSheet, namaDokter) {
        if (!noWA || noWA === "-" || noWA === "") {
            alert("⚠️ Nomor WhatsApp pasien tidak ditemukan di database!");
            return;
        }

        // 1. Format Nomor Telepon Pintar (Anti-0-Hilang)
        let noWaBersih = noWA.toString().trim().replace(/\D/g, '');
        if (noWaBersih.startsWith('0')) {
            noWaBersih = '62' + noWaBersih.substring(1);
        } else if (noWaBersih.startsWith('8')) {
            noWaBersih = '62' + noWaBersih;
        }

        // 2. Template Personalization (Otomatis Mendatang vs Terlewat)
        const drTeks = formatInfoDokter(namaDokter).untukWa;
        const teksPesan = buatPesanWaKontrol(namaPasien, drTeks, tanggal);

        // 3. Eksekusi Buka WhatsApp
        let linkWA = `https://api.whatsapp.com/send?phone=${noWaBersih}&text=${encodeURIComponent(teksPesan)}`;
        window.open(linkWA, '_blank');

        // 4. Update tampilan lokal secara instan
        const itemLokal = rawDataKontrol.find(item => Number(item.row) === Number(rowSheet));
        if (itemLokal) {
            itemLokal.status = "Sudah Di-WA";
            window.renderTabelPengingat();
        }

        // 5. Diam-diam update status di Database
        fetch(WEB_APP_URL, {
            method: "POST",
            body: JSON.stringify({
                action: "updateStatusKontrol",
                row: rowSheet,
                statusBaru: "Sudah Di-WA"
            })
        })
        .then(res => res.json())
        .then(res => {
            if (res.result === "success") {
                setTimeout(() => {
                    window.muatDataPengingat();
                }, 2000);
            }
        })
        .catch(err => console.error("Gagal update status otomatis", err));
    };

    // =====================================================================
    // 5. MANUAL OVERRIDE: TANDAI SELESAI (ANTISIPASI DOKTER PENGGANTI)
    // =====================================================================
    window.tandaiSelesaiKontrol = function(rowSheet, namaPasien, namaDokter) {
        const infoDr = (namaDokter && namaDokter !== "-") ? ` (${namaDokter})` : "";
        const pesanKonfirmasi = AKSI_WORKLIST_CONFIG.tutupJadwal.konfirmasi
            .replace("{namaPasien}", namaPasien || "-")
            .replace("{infoDokter}", infoDr);
        const setuju = confirm(pesanKonfirmasi);
        if (!setuju) return;

        // Simpan status lama untuk rollback jika koneksi gagal
        const itemLokal = rawDataKontrol.find(item => Number(item.row) === Number(rowSheet));
        const statusSebelumnya = itemLokal ? itemLokal.status : "Menunggu";

        if (itemLokal) {
            itemLokal.status = "Telah Datang (Selesai)";
            window.renderTabelPengingat();
        }

        fetch(WEB_APP_URL, {
            method: "POST",
            body: JSON.stringify({
                action: "updateStatusKontrol",
                row: rowSheet,
                statusBaru: "Telah Datang (Selesai)"
            })
        })
        .then(res => res.json())
        .then(res => {
            if (res.result === "success") {
                setTimeout(() => {
                    window.muatDataPengingat();
                }, 1500);
            } else {
                if (itemLokal) {
                    itemLokal.status = statusSebelumnya;
                    window.renderTabelPengingat();
                }
                alert("⚠️ Gagal menandai selesai: " + (res.message || "Terjadi kesalahan server."));
            }
        })
        .catch(err => {
            console.error("Gagal manual override selesai:", err);
            if (itemLokal) {
                itemLokal.status = statusSebelumnya;
                window.renderTabelPengingat();
            }
            alert("⚠️ Koneksi terputus. Status dikembalikan seperti semula.");
        });
    };

    // Inisialisasi tanggal default saat DOM siap
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", function() {
            inisialisasiDropdownPreset();
            sinkronInputTanggalDariPreset(false);
        });
    } else {
        inisialisasiDropdownPreset();
        sinkronInputTanggalDariPreset(false);
    }

})();