/**
 * What search engines see for each page, in each language. Used at build time (scripts/prerender.mjs
 * writes it into each page's HTML) and in the browser (Layout keeps the tab title in step).
 */
import { APP_NAME, REPO_URL } from "./config";
import { LANG, LOCALES, PAGE_IDS, pathFor, type Locale, type PageId } from "./i18n";

/** Where the app is published. Change it here if the domain changes; canonical URLs and the sitemap follow. */
export const SITE_URL = "https://raw.ouidaddy.app";

export interface PageMeta {
  title: string;
  description: string;
  /** false = keep out of search results (personal pages with nothing to find) */
  index: boolean;
  /** schema.org JSON-LD for the page, if any */
  jsonLd?: object;
}

type Words = { title: string; description: string; name?: string };

/** Titles carry the words people search for in each language. */
const WORDS: Record<PageId, Record<Locale, Words>> = {
  home: {
    en: {
      title: `${APP_NAME}: free photo editor, Lightroom presets, Fuji recipes and LUTs`,
      description: "A free photography workspace in your browser: edit photos, use Lightroom presets and Fujifilm recipes, copy styles as LUTs and convert camera profiles. Nothing is uploaded.",
    },
    fr: {
      title: `${APP_NAME} : éditeur photo, préréglages Lightroom, recettes Fuji et LUT, gratuit`,
      description: "Un espace photo gratuit dans votre navigateur : retouchez vos photos, utilisez préréglages Lightroom et recettes Fujifilm, copiez des styles en LUT et convertissez vos profils d'appareil. Rien n'est téléversé.",
    },
    zh: {
      title: `${APP_NAME}：免費修圖、Lightroom 預設、富士配方與 LUT 工具`,
      description: "在瀏覽器中的免費攝影工作區：修圖、使用 Lightroom 預設與富士配方、把風格複製成 LUT、轉換相機描述檔。不會上傳任何檔案。",
    },
  },
  editor: {
    en: {
      title: `Free RAW photo editor in your browser, no upload | ${APP_NAME}`,
      description: "Edit RAW (Fujifilm RAF, Canon, Nikon, Sony, DNG) and JPEG photos without changing the original: 16-bit highlights and shadows, masks, tone curve, colour grading, batch edits. Runs on your device, nothing is uploaded.",
      name: `${APP_NAME} Photo Editor`,
    },
    fr: {
      title: `Éditeur photo RAW gratuit dans le navigateur, sans téléversement | ${APP_NAME}`,
      description: "Retouchez vos RAW (Fujifilm RAF, Canon, Nikon, Sony, DNG) et JPEG sans toucher l'original : hautes lumières et ombres en 16 bits, masques, courbe de tons, étalonnage, retouche par lot. Tout se passe sur votre appareil.",
      name: `${APP_NAME} Éditeur photo`,
    },
    zh: {
      title: `免費瀏覽器 RAW 修圖工具，不上傳 | ${APP_NAME}`,
      description: "不更動原圖編輯 RAW（富士 RAF、Canon、Nikon、Sony、DNG）與 JPEG：16 位元亮部與陰影、遮色片、色調曲線、顏色分級、批次編輯。在你的裝置上執行，不上傳任何東西。",
      name: `${APP_NAME} 修圖工具`,
    },
  },
  presets: {
    en: {
      title: `Import Lightroom presets (.xmp) and use them anywhere | ${APP_NAME}`,
      description: "Open Lightroom and Camera Raw presets (.xmp, .lrtemplate) in your browser, see exactly what carries over, apply them to photos and export them as .cube LUTs. Free, nothing uploaded.",
      name: `${APP_NAME} Preset Studio`,
    },
    fr: {
      title: `Importez vos préréglages Lightroom (.xmp) et utilisez-les partout | ${APP_NAME}`,
      description: "Ouvrez les préréglages Lightroom et Camera Raw (.xmp, .lrtemplate) dans le navigateur, voyez ce qui est repris, appliquez-les à vos photos et exportez-les en LUT .cube. Gratuit, rien n'est téléversé.",
      name: `${APP_NAME} Studio de préréglages`,
    },
    zh: {
      title: `匯入 Lightroom 預設（.xmp）並到處使用 | ${APP_NAME}`,
      description: "在瀏覽器中開啟 Lightroom 與 Camera Raw 預設（.xmp、.lrtemplate），清楚看到哪些設定能沿用，套用到照片，並匯出成 .cube LUT。免費、不上傳。",
      name: `${APP_NAME} 預設工作室`,
    },
  },
  fuji: {
    en: {
      title: `Fujifilm recipe converter: recipes to Lightroom and LUT | ${APP_NAME}`,
      description: "Build Fujifilm film simulation recipes for the X-T5, read them from text, screenshots or X RAW Studio files, preview them on your photos and export Lightroom presets or .cube LUTs.",
      name: `${APP_NAME} Fuji Studio`,
    },
    fr: {
      title: `Convertisseur de recettes Fujifilm vers Lightroom et LUT | ${APP_NAME}`,
      description: "Créez des recettes de simulation de film Fujifilm pour le X-T5, lisez-les depuis un texte, une capture d'écran ou un fichier X RAW Studio, prévisualisez-les et exportez des préréglages Lightroom ou des LUT .cube.",
      name: `${APP_NAME} Studio Fuji`,
    },
    zh: {
      title: `富士底片配方轉換：轉成 Lightroom 預設與 LUT | ${APP_NAME}`,
      description: "為 X-T5 建立富士底片模擬配方，從文字、螢幕截圖或 X RAW Studio 檔案讀取，在你的照片上預覽，並匯出 Lightroom 預設或 .cube LUT。",
      name: `${APP_NAME} 富士工作室`,
    },
  },
  lab: {
    en: {
      title: `LUT & Colour Lab: make, copy and apply LUTs | ${APP_NAME}`,
      description: "Free colour tools in your browser: copy the style of a photo as a LUT, turn phone presets into LUTs, apply LUTs to photos and rebuild camera profiles.",
    },
    fr: {
      title: `Labo LUT et couleur : créer, copier et appliquer des LUT | ${APP_NAME}`,
      description: "Outils couleur gratuits dans le navigateur : copiez le style d'une photo en LUT, transformez vos préréglages mobiles en LUT, appliquez des LUT et refaites vos profils d'appareil.",
    },
    zh: {
      title: `LUT 與色彩實驗室：製作、複製與套用 LUT | ${APP_NAME}`,
      description: "瀏覽器中的免費色彩工具：把照片的風格複製成 LUT、把手機預設轉成 LUT、為照片套用 LUT，以及重建相機描述檔。",
    },
  },
  style: {
    en: {
      title: `Copy the colour style of any photo as a LUT, free | ${APP_NAME}`,
      description: "Drop a photo whose look you love and get a .cube LUT for your own photos, or rebuild an edit from a before and after pair. Colour science on your device, no AI, no upload.",
      name: `${APP_NAME}: copy a style`,
    },
    fr: {
      title: `Copiez le style couleur de n'importe quelle photo en LUT, gratuit | ${APP_NAME}`,
      description: "Déposez une photo dont vous aimez le rendu et obtenez une LUT .cube pour vos photos, ou refaites une retouche à partir d'un avant-après. Science des couleurs sur votre appareil, sans IA ni téléversement.",
      name: `${APP_NAME} : copier un style`,
    },
    zh: {
      title: `把任何照片的色彩風格複製成 LUT，免費 | ${APP_NAME}`,
      description: "放入一張你喜歡的照片，得到可用在自己照片上的 .cube LUT；或從修圖前後的兩張照片重建修圖效果。在你的裝置上以色彩科學計算，不用 AI、不上傳。",
      name: `${APP_NAME}：複製風格`,
    },
  },
  library: {
    en: { title: `My Library | ${APP_NAME}`, description: "Your photos, presets, recipes and LUTs on this device, with backups." },
    fr: { title: `Ma bibliothèque | ${APP_NAME}`, description: "Vos photos, préréglages, recettes et LUT sur cet appareil, avec sauvegardes." },
    zh: { title: `我的資料庫 | ${APP_NAME}`, description: "你在這台裝置上的照片、預設、配方與 LUT，並可備份。" },
  },
  lut: {
    en: {
      title: `Phone preset to LUT and Lightroom profile, free | ${APP_NAME}`,
      description: "Apply a preset to a colour chart in any phone app, drop the export back in and get a .cube LUT and a Lightroom profile. Free, no upload, no account.",
      name: `${APP_NAME} LUT Studio`,
    },
    fr: {
      title: `Préréglage mobile en LUT et profil Lightroom, gratuit | ${APP_NAME}`,
      description: "Appliquez un préréglage à une charte de couleurs dans n'importe quelle app mobile, déposez l'export et obtenez une LUT .cube et un profil Lightroom. Gratuit, sans téléversement ni compte.",
      name: `${APP_NAME} Studio LUT`,
    },
    zh: {
      title: `手機濾鏡預設轉 LUT 與 Lightroom 描述檔，免費 | ${APP_NAME}`,
      description: "在任何手機 App 中把預設套用到色卡，把匯出的圖片放回來，就能得到 .cube LUT 和 Lightroom 描述檔。免費、不上傳、不需帳號。",
      name: `${APP_NAME} LUT 工作室`,
    },
  },
  apply: {
    en: {
      title: `Apply a LUT to photos in your browser, free | ${APP_NAME}`,
      description: "Put a .cube LUT on a batch of photos and download full-size JPEGs. Before-and-after preview, strength control. The photos never leave your device.",
      name: `${APP_NAME}: apply a LUT`,
    },
    fr: {
      title: `Appliquer une LUT à vos photos dans le navigateur, gratuit | ${APP_NAME}`,
      description: "Appliquez une LUT .cube à un lot de photos et téléchargez des JPEG pleine taille. Aperçu avant-après, réglage de l'intensité. Les photos ne quittent jamais votre appareil.",
      name: `${APP_NAME} : appliquer une LUT`,
    },
    zh: {
      title: `在瀏覽器中為照片套用 LUT，免費 | ${APP_NAME}`,
      description: "一次為多張照片套用 .cube LUT，下載原尺寸 JPEG。可預覽前後對比、調整強度。照片不會離開你的裝置。",
      name: `${APP_NAME}：套用 LUT`,
    },
  },
  profiles: {
    en: {
      title: `Use film profiles on a new camera (DCP converter) | ${APP_NAME}`,
      description: "Lightroom says the camera profile is missing? Rebuild film look profiles (.dcp) for your new camera so your old presets work again. Free, runs in your browser.",
      name: `${APP_NAME} camera profile converter`,
    },
    fr: {
      title: `Vos profils film sur un nouvel appareil (convertisseur DCP) | ${APP_NAME}`,
      description: "Lightroom indique que le profil d'appareil est manquant ? Refaites vos profils de rendu film (.dcp) pour votre nouvel appareil et vos anciens préréglages fonctionnent de nouveau. Gratuit, dans le navigateur.",
      name: `${APP_NAME} convertisseur de profils d'appareil`,
    },
    zh: {
      title: `讓底片描述檔支援新相機（DCP 轉換工具）| ${APP_NAME}`,
      description: "Lightroom 顯示相機描述檔遺失？為新相機重建底片風格描述檔（.dcp），舊的預設就能再次使用。免費，在瀏覽器中執行。",
      name: `${APP_NAME} 相機描述檔轉換工具`,
    },
  },
  about: {
    en: {
      title: `About ${APP_NAME}: free, open-source photo tools`,
      description: "How RAWDaddy works, what it's built on (Extra Sauce), and why your photos and profiles never leave your device. Free software under the GPL v3.",
    },
    fr: {
      title: `À propos de ${APP_NAME} : outils photo gratuits et libres`,
      description: "Comment fonctionne RAWDaddy, sur quoi il repose (Extra Sauce) et pourquoi vos photos et profils ne quittent jamais votre appareil. Logiciel libre sous GPL v3.",
    },
    zh: {
      title: `關於 ${APP_NAME}：免費開源的攝影工具`,
      description: "RAWDaddy 的運作方式、它建立在哪個專案之上（Extra Sauce），以及為什麼你的照片和描述檔永遠不會離開你的裝置。以 GPL v3 授權的自由軟體。",
    },
  },
  projects: {
    en: { title: `My LUTs | ${APP_NAME}`, description: "The LUTs you've made, saved in this browser on this device." },
    fr: { title: `Mes LUT | ${APP_NAME}`, description: "Les LUT que vous avez créées, enregistrées dans ce navigateur sur cet appareil." },
    zh: { title: `我的 LUT | ${APP_NAME}`, description: "你製作的 LUT，儲存在這部裝置的瀏覽器中。" },
  },
  settings: {
    en: { title: `Settings | ${APP_NAME}`, description: "LUT size, saving, language, appearance and stored data." },
    fr: { title: `Réglages | ${APP_NAME}`, description: "Taille des LUT, enregistrement, langue, apparence et données stockées." },
    zh: { title: `設定 | ${APP_NAME}`, description: "LUT 尺寸、儲存方式、語言、外觀與已儲存的資料。" },
  },
};

const INDEXED: Record<PageId, boolean> = { home: true, editor: true, presets: true, fuji: true, lab: true, style: true, lut: true, apply: true, profiles: true, about: true, library: false, projects: false, settings: false };

const app = (page: PageId, l: Locale, name: string, description: string) => ({
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name,
  url: SITE_URL + pathFor(page, l),
  description,
  inLanguage: LANG[l],
  applicationCategory: "MultimediaApplication",
  operatingSystem: "Any (runs in a web browser)",
  browserRequirements: "A modern browser: Chrome, Edge, Safari or Firefox",
  isAccessibleForFree: true,
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  license: "https://www.gnu.org/licenses/gpl-3.0.html",
  codeRepository: REPO_URL,
  isPartOf: { "@type": "WebSite", name: APP_NAME, url: SITE_URL + pathFor("home", l) },
});

/** Questions people ask about editing RAW files in a browser: shown on the editor page and given to search engines. */
export const EDITOR_FAQ: Record<Locale, [string, string][]> = {
  en: [
    ["Can I edit RAW files in the browser?", "Yes. RAWDaddy develops Fujifilm RAF, Canon CR2 and CR3, Nikon NEF, Sony ARW, DNG and more on your device with LibRaw, in 16 bits, so Highlights and Shadows can bring back detail. Nothing is uploaded."],
    ["Are my photos uploaded anywhere?", "No. Photos are read and edited in your browser and stay on this device. There's no account, and RAWDaddy keeps working offline once it has opened."],
    ["Can I edit just part of a photo?", "Yes, with masks: linear and radial gradients with their own exposure, contrast, highlights, shadows, white balance and saturation, limited to bright or dark areas if you like."],
    ["Can I edit many photos at once?", "Copy one photo's settings and paste them on others, apply a preset or a Fujifilm recipe to many, and export them all as one .zip."],
    ["Does it work on iPhone and iPad?", "Yes, in Safari or installed as an app. RAW files open at half size there to stay within memory, and 100 % zoom develops the area on screen at full resolution."],
  ],
  fr: [
    ["Peut-on retoucher des fichiers RAW dans le navigateur ?", "Oui. RAWDaddy développe les RAF Fujifilm, CR2 et CR3 Canon, NEF Nikon, ARW Sony, DNG et d'autres sur votre appareil avec LibRaw, en 16 bits, pour que Hautes lumières et Ombres ramènent des détails. Rien n'est téléversé."],
    ["Mes photos sont-elles envoyées quelque part ?", "Non. Les photos sont lues et retouchées dans votre navigateur et restent sur cet appareil. Pas de compte, et RAWDaddy fonctionne hors ligne une fois ouvert."],
    ["Peut-on retoucher une partie de la photo seulement ?", "Oui, avec les masques : dégradés linéaires et radiaux avec leurs propres exposition, contraste, hautes lumières, ombres, balance des blancs et saturation, limités aux zones claires ou sombres au besoin."],
    ["Peut-on retoucher plusieurs photos à la fois ?", "Copiez les réglages d'une photo et collez-les sur d'autres, appliquez un préréglage ou une recette Fujifilm à plusieurs, et exportez-les toutes en un .zip."],
    ["Est-ce que ça fonctionne sur iPhone et iPad ?", "Oui, dans Safari ou installé comme une app. Les RAW s'y ouvrent à mi-taille pour respecter la mémoire, et le zoom 100 % développe la zone à l'écran en pleine résolution."],
  ],
  zh: [
    ["可以在瀏覽器裡編輯 RAW 檔嗎？", "可以。RAWDaddy 使用 LibRaw 在你的裝置上以 16 位元顯影富士 RAF、Canon CR2 與 CR3、Nikon NEF、Sony ARW、DNG 等格式，讓亮部和陰影能找回細節。不會上傳任何東西。"],
    ["我的相片會被上傳嗎？", "不會。相片在你的瀏覽器裡讀取和編輯，並保留在這台裝置上。不需要帳號，開啟過一次後也能離線使用。"],
    ["可以只編輯相片的一部分嗎？", "可以，使用遮色片：線性和放射狀漸層各有自己的曝光、對比、亮部、陰影、白平衡和飽和度，也可以只作用在亮部或暗部。"],
    ["可以一次編輯多張相片嗎？", "拷貝一張相片的設定並貼到其他相片，把預設集或富士配方套用到多張，再一次匯出成 .zip。"],
    ["可以在 iPhone 和 iPad 上使用嗎？", "可以，在 Safari 中或安裝成 App 使用。RAW 檔在這些裝置上會以一半尺寸開啟以節省記憶體，100% 縮放則會以全解析度顯影畫面上的區域。"],
  ],
};

const faqLd = (l: Locale) => ({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  inLanguage: LANG[l],
  mainEntity: EDITOR_FAQ[l].map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
});

export function metaFor(page: PageId | null, l: Locale): PageMeta {
  if (!page) return notFound(l);
  const w = WORDS[page][l];
  const jsonLd =
    page === "home"
      ? [{ "@context": "https://schema.org", "@type": "WebSite", name: APP_NAME, url: SITE_URL + pathFor("home", l), inLanguage: LANG[l] }, app("home", l, APP_NAME, w.description)]
      : page === "editor"
        ? [app(page, l, w.name!, w.description), faqLd(l)]
        : w.name
          ? app(page, l, w.name, w.description)
          : undefined;
  return { title: w.title, description: w.description, index: INDEXED[page], jsonLd };
}

export function notFound(l: Locale): PageMeta {
  const t = { en: "Page not found", fr: "Page introuvable", zh: "找不到網頁" }[l];
  const d = { en: "That page doesn't exist.", fr: "Cette page n'existe pas.", zh: "這個網頁不存在。" }[l];
  return { title: `${t} | ${APP_NAME}`, description: d, index: false };
}

/** Every page in every language, for the pre-renderer and the sitemap. */
export const ALL_PAGES = LOCALES.flatMap((l) => PAGE_IDS.map((page) => ({ page, locale: l, path: pathFor(page, l) })));
export const isIndexed = (page: PageId) => INDEXED[page];
