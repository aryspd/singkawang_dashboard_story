from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor, as_completed
from functools import lru_cache
from pathlib import Path
from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup
from flask import Flask, jsonify, render_template, url_for

BASE_DIR = Path(__file__).resolve().parent
app = Flask(__name__)

BASEMAPS = {
    "Google Satellite (Current)": {
        "url": "https://{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}",
        "subdomains": ["mt0", "mt1", "mt2", "mt3"],
        "attribution": "Google Satellite",
    },
    "Wayback 2015": {
        "url": "https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/28163/{z}/{y}/{x}",
        "attribution": "Esri World Imagery Wayback",
    },
    "Wayback 2020": {
        "url": "https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/29260/{z}/{y}/{x}",
        "attribution": "Esri World Imagery Wayback",
    },
    "Wayback 2023": {
        "url": "https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/57965/{z}/{y}/{x}",
        "attribution": "Esri World Imagery Wayback",
    },
    "Wayback 2025": {
        "url": "https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/51127/{z}/{y}/{x}",
        "attribution": "Esri World Imagery Wayback",
    },
}



FIELD_PHOTOS = [
    {
        "id": "field_01",
        "filename": "img/field/field_01_kanal_tepi_hutan.jpg",
        "title": "Kanal di tepi bukaan lahan",
        "caption": "Saluran air memperlihatkan kedekatan antara bukaan lahan, kanal drainase, dan tegakan vegetasi yang masih tersisa di sisi area.",
        "category": "Kanal & Hutan",
        "type": "tepi_hutan",
        "type_label": "Tepi Hutan",
        "scenes": ["forest", "context", "field", "conclusion"],
    },
    {
        "id": "field_02",
        "filename": "img/field/field_02_drone_batas_hutan.jpg",
        "title": "Batas hutan dari sudut udara",
        "caption": "Foto drone menunjukkan pola batas antara tutupan hijau yang rapat dengan area yang telah dibuka dan diakses melalui jaringan jalan.",
        "category": "Drone Boundary",
        "type": "drone",
        "type_label": "Drone",
        "scenes": ["forest", "planted", "field", "conclusion"],
    },
    {
        "id": "",
        "id": "field_03",
        "filename": "img/field/field_03_kanal_bukaan_lahan.jpg",
        "title": "Kanal pada area bukaan",
        "lat": 0.973930,
        "lng": 109.123890,
        "location_label": "Singkawang Timur",
        "caption": "Kanal berair gelap muncul di antara sisa-sisa bukaan lahan dan material kayu, memperkuat temuan perubahan tutupan di lapangan.",
        "category": "Kanal Bukaan",
        "type": "kanal",
        "type_label": "Kanal",
        "scenes": ["deforestasi", "context", "field", "conclusion"],
    },
    {
        "id": "",
        "id": "field_04",
        "filename": "img/field/field_04_jalan_bukaan_dengan_motor.jpg",
        "title": "Akses jalan menuju area bukaan",
        "lat": 0.973888,
        "lng": 109.123907,
        "location_label": "Singkawang Timur",
        "caption": "Akses jalan tanah dan kendaraan roda dua memperlihatkan keterjangkauan lapangan menuju area yang telah dibuka di tepi vegetasi.",
        "category": "Akses Lapangan",
        "type": "bukaan_lahan",
        "type_label": "Bukaan Lahan",
        "scenes": ["deforestasi", "field", "conclusion"],
    },
    {
        "id": "field_05",
        "filename": "img/field/field_05_lanskap_kebun_udara.jpg",
        "title": "Hamparan kebun dari udara",
        "caption": "Foto drone memperlihatkan blok planted yang luas, pola jaringan jalan, dan bentuk lanskap secara menyeluruh dengan latar perbukitan.",
        "category": "Drone Planted",
        "type": "drone",
        "type_label": "Drone",
        "scenes": ["planted", "field", "conclusion"],
    },
    {
        "id": "",
        "id": "field_06",
        "filename": "img/field/field_06_kanal_di_kebun.jpg",
        "title": "Kanal di dalam areal planted",
        "lat": 0.983525,
        "lng": 109.114802,
        "location_label": "Singkawang Timur",
        "caption": "Saluran drainase berada di sisi jalan kebun dan diapit oleh tanaman sawit, menunjukkan hubungan antara pengelolaan lahan dan hidrologi mikro.",
        "category": "Drainase Kebun",
        "type": "kanal",
        "type_label": "Kanal",
        "scenes": ["planted", "context", "field", "conclusion"],
    },
    {
        "id": "field_07",
        "filename": "img/field/field_07_tbs_di_bangunan_kebun.jpg",
        "title": "Aktivitas pengumpulan hasil panen",
        "caption": "Tandan buah segar terlihat dikumpulkan di dekat bangunan kebun, memberi konteks operasional terhadap keberadaan area planted di sekitar lokasi.",
        "category": "Temuan Operasional",
        "type": "planted",
        "type_label": "Planted",
        "scenes": ["mill", "planted", "field", "conclusion"],
    },
    {
        "id": "",
        "id": "field_08",
        "filename": "img/field/field_08_jalan_tanah_bukaan.jpg",
        "title": "Jalan tanah pada lahan terbuka",
        "lat": 0.974070,
        "lng": 109.124095,
        "location_label": "Singkawang Timur",
        "caption": "Jalur tanah dengan permukaan terbuka menunjukkan perubahan fisik di lapangan yang konsisten dengan area bukaan pada interpretasi spasial.",
        "category": "Bukaan Lahan",
        "type": "bukaan_lahan",
        "type_label": "Bukaan Lahan",
        "scenes": ["deforestasi", "field", "conclusion"],
    },
    {
        "id": "field_09",
        "filename": "img/field/field_09_akses_kebun_dan_bukaan.jpg",
        "title": "Akses kebun dan bukaan vegetasi",
        "caption": "Foto memperlihatkan peralihan dari semak dan tanaman sawit ke area terbuka dengan akses jalan, membantu membaca struktur ruang di lapangan.",
        "category": "Akses & Bukaan",
        "type": "bukaan_lahan",
        "type_label": "Bukaan Lahan",
        "scenes": ["deforestasi", "planted", "field", "conclusion"],
    },
    {
        "id": "",
        "id": "field_10",
        "filename": "img/field/field_10_drainase_tepi_hutan.jpg",
        "title": "Drainase pada tepi tegakan",
        "lat": 0.971023,
        "lng": 109.123862,
        "location_label": "Singkawang Timur",
        "caption": "Saluran air berada di tepi tegakan yang masih rapat dan berdekatan dengan koridor lahan terbuka, memperlihatkan transisi yang jelas di lapangan.",
        "category": "Tepi Hutan",
        "type": "tepi_hutan",
        "type_label": "Tepi Hutan",
        "scenes": ["forest", "context", "field", "conclusion"],
    },
    {
        "id": "field_11",
        "filename": "img/field/field_11_mosaik_kebun_hutan_udara.jpg",
        "title": "Mosaik planted dan hutan",
        "caption": "Foto udara menonjolkan mosaik antara blok planted, koridor akses, dan tutupan hutan yang tersisa dalam satu bentang lanskap.",
        "category": "Mosaik Lanskap",
        "type": "drone",
        "type_label": "Drone",
        "scenes": ["forest", "planted", "field", "conclusion"],
    },
    {
        "id": "field_12",
        "filename": "img/field/field_12_blok_planted_dan_hutan.jpg",
        "title": "Blok planted berbatasan dengan hutan",
        "caption": "Pola barisan planted terlihat jelas pada satu sisi, sementara sisi lainnya masih didominasi tutupan hutan yang lebih rapat.",
        "category": "Interface",
        "type": "drone",
        "type_label": "Drone",
        "scenes": ["forest", "planted", "field", "conclusion"],
    },
    {
        "id": "field_13",
        "filename": "img/field/field_13_kanal_topdown.jpg",
        "title": "Jejak kanal dari atas",
        "caption": "Saluran memanjang tampak jelas dari citra drone dan memotong area planted, menjadi indikator penting dalam observasi lapangan dan interpretasi citra.",
        "category": "Drone Kanal",
        "type": "kanal",
        "type_label": "Kanal",
        "scenes": ["planted", "field", "conclusion"],
    },
    {
        "id": "field_14",
        "filename": "img/field/field_14_hamparan_planted_udara.jpg",
        "title": "Hamparan planted skala bentang",
        "caption": "Blok planted yang luas terlihat dominan pada foto udara, memperjelas sebaran ruang dan orientasi barisan tanaman dalam skala bentang.",
        "category": "Landscape Drone",
        "type": "drone",
        "type_label": "Drone",
        "scenes": ["planted", "field", "conclusion"],
    },
    {
        "id": "field_15",
        "filename": "img/field/field_15_pertemuan_kebun_hutan.jpg",
        "title": "Pertemuan kebun dan hutan",
        "caption": "Batas yang cukup tegas antara kebun dan hutan tampak pada foto udara, membantu menunjukkan area transisi yang penting untuk diperiksa lebih lanjut.",
        "category": "Batas Ruang",
        "type": "tepi_hutan",
        "type_label": "Tepi Hutan",
        "scenes": ["forest", "planted", "field", "conclusion"],
    },
    {
        "id": "field_16",
        "filename": "img/field/field_16_kanal_dalam_areal_planted.jpg",
        "title": "Kanal dalam areal planted",
        "caption": "Kanal gelap memotong areal planted dan sisi jalan kebun, memperlihatkan kondisi hidrologi dan pengelolaan di lapangan.",
        "category": "Kanal Planted",
        "type": "kanal",
        "type_label": "Kanal",
        "scenes": ["planted", "context", "field", "conclusion"],
    },
    {
        "id": "field_17",
        "filename": "img/field/field_17_koridor_batas_hutan.jpg",
        "title": "Koridor batas pada tepi hutan",
        "caption": "Sebuah koridor memanjang tampak memisahkan planted dan hutan, penting sebagai petunjuk visual untuk membaca batas penggunaan lahan.",
        "category": "Koridor Tepi Hutan",
        "type": "tepi_hutan",
        "type_label": "Tepi Hutan",
        "scenes": ["forest", "planted", "field", "conclusion"],
    },
    {
        "id": "field_18",
        "filename": "img/field/field_18_lanskap_udara_dengan_bukit.jpg",
        "title": "Lanskap udara dengan latar perbukitan",
        "caption": "Foto udara ini memperlihatkan dominasi area planted dan konteks bentang alam yang lebih luas, termasuk relief perbukitan di kejauhan.",
        "category": "Drone Overview",
        "type": "drone",
        "type_label": "Drone",
        "scenes": ["planted", "field", "conclusion"],
    },
    {
        "id": "",
        "id": "field_19",
        "filename": "img/field/field_19_pembukaan_lahan_tepi_hutan.jpg",
        "title": "Pembukaan lahan di tepi tegakan",
        "lat": 0.982702,
        "lng": 109.108527,
        "location_label": "Perbatasan Singkawang - Sambas",
        "caption": "Lahan terbuka terlihat berada dekat tegakan yang masih rapat, memberi indikasi lokasi transisi yang relevan untuk verifikasi lapangan.",
        "category": "Bukaan Tepi Hutan",
        "type": "bukaan_lahan",
        "type_label": "Bukaan Lahan",
        "scenes": ["deforestasi", "forest", "field", "conclusion"],
    },
]

def get_field_photos() -> list[dict]:
    return [
        {
            **item,
            "src": url_for("static", filename=item["filename"]),
        }
        for item in FIELD_PHOTOS
    ]

NEWS_ITEMS = [
    {
        "title": "Grebek Gudang Kayu, Polhut Sita 4.100 Batang Kayu Ilegal di Singkawang",
        "source": "Kompas",
        "date": "3 Mei 2017",
        "category": "Illegal Logging",
        "summary": "Konteks penegakan hukum terhadap peredaran kayu ilegal di wilayah Singkawang.",
        "url": "https://regional.kompas.com/read/2017/05/03/23105261/grebek.gudang.kayu.polhut.sita.4.100.batang.kayu.ilegal.di.singkawang",
    },
    {
        "title": "Maraknya Penambang Emas Ilegal Tanpa Izin (PETI) di Singkawang Timur",
        "source": "Corong Kasus",
        "date": "6 Juni 2025",
        "category": "PETI",
        "summary": "Berita mengenai aktivitas PETI di wilayah Singkawang Timur, termasuk kawasan Maya Sopa.",
        "url": "https://corongkasus.com/maraknya-penambang-emas-ilegal-tanpa-izin-peti-di-singkawang-timursehingga-merenggut-nyawa-seseorang/",
        "fallback_image": "/static/img/peti-singkawang.png",
    },
    {
        "title": "Profil Wilayah Maya Sopa, Singkawang Timur",
        "source": "Sekolapedia / Ensiklopedia",
        "date": "Referensi wilayah",
        "category": "Profil Wilayah",
        "summary": "Referensi profil administratif Maya Sopa sebagai bagian dari Kecamatan Singkawang Timur.",
        "url": "https://daftarsekolah.spmb.teknokrat.ac.id/ensiklopedia/?wiki_title=Maya_Sopa,_Singkawang_Timur,_Singkawang",
    },
    {
        "title": "Pemerintah Daerah Kota Singkawang",
        "source": "BPK RI Perwakilan Kalimantan Barat",
        "date": "Referensi institusi",
        "category": "Pemerintahan",
        "summary": "Referensi kelembagaan dan profil Pemerintah Daerah Kota Singkawang.",
        "url": "https://kalbar.bpk.go.id/pemerintah-daerah-kota-singkawang/",
    },
    {
        "title": "Musim Kemarau, Air Baku di Singkawang Krisis",
        "source": "Singkawang Media",
        "date": "17 Juli 2025",
        "category": "Krisis Air",
        "summary": "Kemarau panjang menekan suplai air baku dan distribusi air bersih di Kota Singkawang.",
        "url": "https://singkawangmedia.com/musim-kemarau-air-baku-di-singkawang-krisis",
    },
    {
        "title": "Banjir di Kota Singkawang Semakin Meluas",
        "source": "ANTARA",
        "date": "6 November 2022",
        "category": "Banjir",
        "summary": "Banjir yang meluas di Singkawang mengganggu aktivitas masyarakat dan memerlukan evakuasi warga terdampak.",
        "url": "https://www.antaranews.com/berita/3225849/banjir-di-kota-singkawang-semakin-meluas",
        "fallback_image": "https://img.antaranews.com/cache/1200x800/2022/11/06/WhatsApp-Image-2022-11-06-at-14.38.50.jpeg",
    },
    {
        "title": "16 Warga Mengungsi Akibat Banjir dan Longsor di Singkawang",
        "source": "BNPB",
        "date": "Berita kebencanaan",
        "category": "Banjir & Longsor",
        "summary": "Referensi resmi BNPB mengenai dampak banjir dan longsor di Singkawang.",
        "url": "https://bnpb.go.id/berita/16-warga-mengungsi-akibat-banjir-dan-longsor-di-singkawang",
    },
]


def _extract_meta(url: str) -> dict:
    """Mengambil og:image dan deskripsi artikel. Jika gagal, UI memakai placeholder."""
    try:
        response = requests.get(
            url,
            timeout=5,
            headers={
                "User-Agent": (
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"
                )
            },
        )
        response.raise_for_status()
        soup = BeautifulSoup(response.text, "html.parser")
        image_meta = soup.find("meta", property="og:image") or soup.find(
            "meta", attrs={"name": "twitter:image"}
        )
        desc_meta = soup.find("meta", property="og:description") or soup.find(
            "meta", attrs={"name": "description"}
        )
        image = image_meta.get("content", "") if image_meta else ""
        description = desc_meta.get("content", "") if desc_meta else ""
        if image:
            image = urljoin(url, image)
        return {"image": image, "description": description}
    except Exception:
        return {"image": "", "description": ""}


@lru_cache(maxsize=1)
def get_news_items() -> list[dict]:
    # Paralel agar halaman tidak menunggu satu URL demi satu URL.
    enriched = [dict(item) for item in NEWS_ITEMS]
    with ThreadPoolExecutor(max_workers=7) as executor:
        future_map = {
            executor.submit(_extract_meta, item["url"]): idx
            for idx, item in enumerate(enriched)
        }
        for future in as_completed(future_map):
            idx = future_map[future]
            meta = future.result()
            enriched[idx]["image"] = meta.get("image", "") or enriched[idx].get("fallback_image", "")
            if meta.get("description"):
                enriched[idx]["meta_description"] = meta["description"]
    return enriched


@app.route("/")
def story():
    return render_template(
        "story.html",
        page="story",
        basemaps=BASEMAPS,
        news=get_news_items(),
        field_photos=get_field_photos(),
    )


@app.route("/overview")
def overview():
    return render_template(
        "overview.html",
        page="overview",
        basemaps=BASEMAPS,
        news=get_news_items(),
    )


@app.route("/map")
def map_page():
    return render_template(
        "map.html",
        page="map",
        basemaps=BASEMAPS,
        news=get_news_items(),
    )


@app.route("/api/basemaps")
def api_basemaps():
    return jsonify(BASEMAPS)


@app.route("/api/news")
def api_news():
    return jsonify(get_news_items())


@app.errorhandler(404)
def not_found(_error):
    return render_template("404.html", page="404"), 404


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=True)
