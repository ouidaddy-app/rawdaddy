/**
 * Français (Canada). Vocabulaire de StripDaddy : téléverser, préréglage, hors ligne, réglages.
 * Typographie : apostrophe ’ et espace insécable avant : ; ? ! et à l’intérieur des « ».
 */
import { FR_WORKSPACE } from "./fr-workspace";

const nbsp = (s: string) => s.replace(/ ([:;?!»%])/g, " $1").replace(/« /g, "« ").replace(/'/g, "’");

const RAW: Record<string, string> = {
  /* ---------- app shell ---------- */
  "Nothing here.": "Rien ici.",
  "That page doesn't exist.": "Cette page n'existe pas.",
  "Back to the start": "Retour à l'accueil",
  "Original": "Original",
  "Compare original and LUT": "Comparer l'original et la LUT",
  "The blank colour chart": "La charte de couleurs vierge",
  "LUT Studio": "Studio LUT",
  "Camera profiles": "Profils d'appareil",
  "Apply a LUT": "Appliquer une LUT",
  "My LUTs": "Mes LUT",
  "Home": "Accueil",
  "Language": "Langue",
  "Skip to content": "Aller au contenu",
  "RAWDaddy, home": "RAWDaddy, accueil",
  "Tools": "Outils",
  "Install": "Installer",
  "Settings": "Réglages",
  "Loading…": "Chargement…",
  "Footer": "Pied de page",
  "About": "À propos",
  "Put your progress photos side by side, years apart, and export a story-ready comparison. On this device.": "Placez vos photos de progression côte à côte, à des années d’écart, et exportez une comparaison prête pour les stories. Sur cet appareil.",
  "Blur, resize and clean photos with StripDaddy": "Flouter, redimensionner et nettoyer ses photos avec StripDaddy",
  "Source code": "Code source",
  "More apps from OuiDaddy": "Plus d'apps de OuiDaddy",
  "More apps from": "Plus d'apps de",
  "everything runs in this tab, nothing is uploaded": "tout se passe dans cet onglet, rien n'est téléversé",
  "Keep the look. Take it anywhere.": "Gardez le rendu. Emportez-le partout.",
  "Breadcrumb": "Fil d'Ariane",
  "App": "App",

  /* ---------- LUT actions ---------- */
  "Couldn't make that file: {why}": "Impossible de créer ce fichier : {why}",
  "Download .cube": "Télécharger le .cube",
  "Making…": "Création…",
  "Lightroom profile": "Profil Lightroom",
  "Other formats": "Autres formats",
  "Resolve, Nuke, cameras and monitors": "Resolve, Nuke, caméras et moniteurs",
  "HALD image (.png)": "Image HALD (.png)",
  "Affinity Photo, GIMP, darktable, RawTherapee": "Affinity Photo, GIMP, darktable, RawTherapee",
  "Hide preview": "Masquer l'aperçu",
  "Preview": "Aperçu",
  "Hide Fujifilm recipe": "Masquer la recette Fujifilm",
  "Fujifilm recipe": "Recette Fujifilm",
  "Apply to photos": "Appliquer à des photos",
  "Couldn't open the share sheet. Use Download instead.": "Impossible d'ouvrir le menu de partage. Utilisez plutôt Télécharger.",
  "Share": "Partager",
  "Strength": "Intensité",
  "Test colours, with the LUT": "Couleurs d'essai, avec la LUT",
  "Test colours, original": "Couleurs d'essai, originales",
  "Opening…": "Ouverture…",
  "Try another photo": "Essayer une autre photo",
  "Try it on one of your photos": "L'essayer sur une de vos photos",
  "Back to the test colours": "Revenir aux couleurs d'essai",
  "The photo stays on this device.": "La photo reste sur cet appareil.",
  "Couldn't open that photo. Try a JPEG or PNG.": "Impossible d'ouvrir cette photo. Essayez un JPEG ou un PNG.",

  /* ---------- Fujifilm recipe ---------- */
  "The look is black and white.": "Le rendu est en noir et blanc.",
  "Muted colour with firm contrast.": "Couleurs sourdes et contraste marqué.",
  "Muted, warm colour.": "Couleurs sourdes et chaudes.",
  "Muted colour and soft, flat contrast.": "Couleurs sourdes et contraste doux, plat.",
  "Strong, saturated colour.": "Couleurs franches et saturées.",
  "Natural colour with soft contrast.": "Couleurs naturelles et contraste doux.",
  "Natural colour and contrast.": "Couleurs et contraste naturels.",
  "Film simulation": "Simulation de film",
  "warm tone": "ton chaud",
  "cool tone": "ton froid",
  "White balance shift": "Décalage de la balance des blancs",
  "not used": "non utilisé",
  "Highlight": "Hautes lumières",
  "Shadow": "Ombres",
  "Color": "Couleur",
  "Fujifilm recipe: a starting point": "Recette Fujifilm : un point de départ",
  "Set these on the camera, then fine-tune by eye: a LUT and a film simulation never match exactly.":
    "Entrez ces réglages dans l'appareil, puis peaufinez à l'œil : une LUT et une simulation de film ne correspondent jamais tout à fait.",
  "The look lifts its blacks, which the camera can't do. Shadow −2 gets closest.":
    "Le rendu éclaircit les noirs, ce que l'appareil ne peut pas faire. Ombres −2 s'en approche le plus.",
  "Grain, clarity and dynamic range aren't in a LUT: choose them to taste.":
    "Le grain, la clarté et la plage dynamique ne sont pas dans une LUT : choisissez-les à votre goût.",

  /* ---------- engine messages ---------- */
  "It's {w}×{h}, and the whole chart couldn't be found in it. Was it cropped? Export the whole chart.":
    "L'image fait {w}×{h} et la charte entière n'y a pas été trouvée. A-t-elle été recadrée ? Exportez la charte au complet.",
  "Part of the chart's colour patches are cut off. Export the whole chart, without cropping.":
    "Une partie des pastilles de couleur de la charte est coupée. Exportez la charte au complet, sans recadrer.",
  "The chart's edge was cropped a little. All the patches are there, so the LUT isn't affected.":
    "Le bord de la charte a été un peu recadré. Toutes les pastilles sont là, la LUT n'est donc pas touchée.",
  "Found the chart inside a larger image (the app may have added a frame) and read it from there.":
    "La charte a été trouvée dans une image plus grande (l'app a peut-être ajouté un cadre) et lue à partir de là.",
  "The export was stretched {n}%; corrected for it.": "L'export était étiré de {n} % ; c'est corrigé.",
  "Exported at {w}px instead of {size}px; scaled to match.": "Exporté à {w} px au lieu de {size} px ; mis à l'échelle.",
  "The chart is {n}px instead of {size}px; scaled to match.": "La charte fait {n} px au lieu de {size} px ; mise à l'échelle.",
  "The export is quite small, so patches blur into each other. Export at full size if the app allows it.":
    "L'export est assez petit, alors les pastilles se mélangent. Exportez en pleine taille si l'app le permet.",
  "Too little of the grey border is left to check for a vignette or grain.":
    "Il reste trop peu de bordure grise pour vérifier la présence d'un vignettage ou de grain.",
  "Part of the grey border was cut off, so the vignette and grain checks used the edges that are left.":
    "Une partie de la bordure grise a été coupée ; les vérifications du vignettage et du grain ont utilisé les bords qui restent.",
  "The border isn't even (it varies by {n}/255), so the preset probably adds a vignette or light leak. The LUT holds the colour only; add the vignette back with your editor's sliders.":
    "La bordure n'est pas uniforme (elle varie de {n}/255), alors le préréglage ajoute sans doute un vignettage ou une fuite de lumière. La LUT ne garde que la couleur ; rajoutez le vignettage avec les curseurs de votre logiciel.",
  "The border is grainy, so the preset probably adds grain. The LUT ignores grain; use your editor's grain slider for that.":
    "La bordure est granuleuse, alors le préréglage ajoute sans doute du grain. La LUT ignore le grain ; utilisez pour ça le curseur de grain de votre logiciel.",
  "The patches aren't clean: they look blurred, sharpened or slightly misaligned. Export the chart at full size, with no other edits, for the most accurate LUT.":
    "Les pastilles ne sont pas nettes : elles semblent floues, accentuées ou un peu décalées. Exportez la charte en pleine taille, sans autre retouche, pour la LUT la plus fidèle.",
  "This looks almost identical to the blank chart. Was the preset applied?":
    "C'est presque identique à la charte vierge. Le préréglage a-t-il été appliqué ?",
  "Not a valid 3D .cube file.": "Ce n'est pas un fichier .cube 3D valide.",
  "Converted from {name} to sRGB.": "Converti de {name} en sRGB.",
  "This browser can't give us a canvas to read the image.": "Ce navigateur ne fournit pas de canevas pour lire l'image.",
  "That TIFF has no image inside.": "Ce TIFF ne contient aucune image.",
  "This browser can't open HEIC files. Export the chart from the app as JPEG or PNG instead.":
    "Ce navigateur ne peut pas ouvrir les fichiers HEIC. Exportez plutôt la charte de l'app en JPEG ou en PNG.",
  "Couldn't open this file as an image. Use a JPEG, PNG, WebP or TIFF export.":
    "Impossible d'ouvrir ce fichier comme image. Utilisez un export JPEG, PNG, WebP ou TIFF.",
  "This isn't a DCP camera profile.": "Ce n'est pas un profil d'appareil DCP.",
  "This DCP file is damaged.": "Ce fichier DCP est endommagé.",
  "This DCP file uses a data type it shouldn't.": "Ce fichier DCP utilise un type de données qu'il ne devrait pas.",
  "Not a camera profile: there's no profile name or camera model inside.":
    "Ce n'est pas un profil d'appareil : il ne contient ni nom de profil ni modèle d'appareil.",
  "Couldn't analyse this profile ({why}).": "Impossible d'analyser ce profil ({why}).",
  "The profile worker stopped.": "Le processus d'analyse des profils s'est arrêté.",
  "The camera model inside doesn't match.": "Le modèle d'appareil indiqué dans le fichier ne correspond pas.",
  "The profile name inside doesn't match.": "Le nom de profil indiqué dans le fichier ne correspond pas.",
  "The colour matrix is missing.": "La matrice de couleurs est manquante.",
  "The look table size is wrong.": "La taille de la table de rendu est incorrecte.",
  "The look table is incomplete.": "La table de rendu est incomplète.",
  "The look table has invalid numbers.": "La table de rendu contient des valeurs invalides.",
  "The look table encoding is wrong.": "L'encodage de la table de rendu est incorrect.",
  "The tone curve is missing.": "La courbe de tons est manquante.",
  "The tone curve is malformed.": "La courbe de tons est mal formée.",
  "That file isn't a RAWDaddy backup.": "Ce fichier n'est pas une sauvegarde RAWDaddy.",
  "The processing worker crashed.": "Le processus de traitement a planté.",
  "JPEG encoding failed.": "L'encodage JPEG a échoué.",

  /* ---------- About ---------- */
  "Free photo tools that run on your device.": "Des outils photo gratuits qui fonctionnent sur votre appareil.",
  "It's built on {es}, a desktop app by wrkxflw. Both engines are ports of its code: the LUT engine gives the same .cube files to six decimal places, and the profile converter writes byte-identical profiles from the same look table.":
    "Il repose sur {es}, une app de bureau de wrkxflw. Les deux moteurs sont des portages de son code : le moteur de LUT donne les mêmes fichiers .cube à six décimales près, et le convertisseur écrit des profils identiques à l'octet près à partir de la même table de rendu.",
  "The Lightroom profile (.xmp) format follows {xmp} by Michele Renzullo.":
    "Le format des profils Lightroom (.xmp) suit {xmp}, de Michele Renzullo.",
  "Like Extra Sauce, {app} is free software under the GNU General Public License v3. You can read, change and share {source}.":
    "Comme Extra Sauce, {app} est un logiciel libre sous licence publique générale GNU v3. Vous pouvez lire, modifier et partager {source}.",
  "© {year} {owner}. Free software under the GPL-3.0 — keep it open, keep the credit.": "© {year} {owner}. Logiciel libre sous licence GPL-3.0 — gardez-le ouvert, gardez les crédits.",
  "Tip {app}": "Donner un pourboire à {app}",
  "{n} photos saved with {app}. If it's earning its keep, a tip keeps it free.": "{n} photos enregistrées avec {app}. S'il vous rend service, un pourboire le garde gratuit.",
  "Tip": "Pourboire",
  "Don't ask again": "Ne plus demander",
  "Hosting and bandwidth, so it stays fast and free": "L'hébergement et la bande passante, pour qu'il reste rapide et gratuit",
  "New tools and newer cameras": "De nouveaux outils et les appareils récents",
  "More Daddy Recipes": "Plus de Daddy Recipes",
  "Thank you": "Merci",
  "If you left a tip, thank you. It goes straight into keeping {app} free, with no ads and no account.": "Si vous avez laissé un pourboire, merci. Il sert directement à garder {app} gratuit, sans publicité ni compte.",
  "Back to my photos": "Retour à mes photos",
  "{app} has no ads, no account and no subscription, and your photos never leave your device. Tips are what keep it that way.": "{app} n'a ni publicité, ni compte, ni abonnement, et vos photos ne quittent jamais votre appareil. Les pourboires permettent que ça reste ainsi.",
  "Tip on Ko-fi": "Pourboire sur Ko-fi",
  "One-off, any amount, no Ko-fi account needed. Opens ko-fi.com.": "Ponctuel, du montant de votre choix, sans compte Ko-fi. Ouvre ko-fi.com.",
  "No budget? Sharing it helps just as much.": "Pas de budget ? Le partager aide tout autant.",
  "Link copied": "Lien copié",
  "Share {app}": "Partager {app}",
  "{app} is free, with no ads and no account, and it stays that way. If it saves you time, a tip pays for hosting and the hours that go into it.": "{app} est gratuit, sans publicité ni compte, et le restera. S'il vous fait gagner du temps, un pourboire paie l'hébergement et les heures passées dessus.",
  "its source code": "son code source",
  "To remove location, camera and date details from photos before sharing them, use its sister tool {strip}.":
    "Pour retirer la position, l'appareil et la date de vos photos avant de les partager, utilisez son outil frère {strip}.",
  "Install it from your browser's menu (Add to Home Screen on iPhone, Install app on Chrome) and it works offline.":
    "Installez-le depuis le menu de votre navigateur (Sur l'écran d'accueil sur iPhone, Installer l'app dans Chrome) et il fonctionne hors ligne.",

  /* ---------- Apply ---------- */
  "Those aren't photos this page can open. Use JPEG, PNG, WebP or HEIC.":
    "Cette page ne peut pas ouvrir ces fichiers. Utilisez du JPEG, PNG, WebP ou HEIC.",
  "Couldn't read that file as a .cube LUT.": "Impossible de lire ce fichier comme une LUT .cube.",
  "Couldn't open this photo.": "Impossible d'ouvrir cette photo.",
  "Put one of your LUTs on a batch of photos and get JPEGs back. The photos stay on this device.":
    "Appliquez une de vos LUT à un lot de photos et récupérez des JPEG. Les photos restent sur cet appareil.",
  "Choose a LUT": "Choisir une LUT",
  "LUT": "LUT",
  "From a file": "À partir d'un fichier",
  "No saved LUTs yet. Make one in {studio}, or open a .cube file.":
    "Aucune LUT enregistrée pour l'instant. Créez-en une dans le {studio}, ou ouvrez un fichier .cube.",
  "{n}-point": "{n} points",
  "Open a .cube file": "Ouvrir un fichier .cube",
  "You get full-size JPEGs at 92% quality, in sRGB. Your originals aren't changed.":
    "Vous obtenez des JPEG pleine taille en qualité 92 %, en sRGB. Vos originaux ne sont pas modifiés.",
  "The new files carry no metadata: no location, no camera details, no capture date. Already clean for posting, like {app} would leave them.":
    "Les nouveaux fichiers n'ont aucune métadonnée : ni position, ni appareil, ni date de prise de vue. Déjà propres pour la publication, comme les laisserait {app}.",
  "For raw files, use the Lightroom profile instead: it keeps everything editable.":
    "Pour les fichiers RAW, utilisez plutôt le profil Lightroom : tout reste modifiable.",
  "Add photos": "Ajouter des photos",
  "Drop photos here": "Déposez vos photos ici",
  "JPEG, PNG, WebP or HEIC. As many as you like.": "JPEG, PNG, WebP ou HEIC. Autant que vous voulez.",
  "Add more photos": "Ajouter d'autres photos",
  "Choose photos": "Choisir des photos",
  "Drag the line to compare. Tap a photo below to preview it.":
    "Faites glisser la ligne pour comparer. Touchez une photo ci-dessous pour l'afficher.",
  "Choose a LUT to see it on your photo.": "Choisissez une LUT pour la voir sur votre photo.",
  "Preview {name}": "Afficher {name}",
  "Failed": "Échec",
  "Remove {name}": "Retirer {name}",
  "Working on {i} of {n}…": "Traitement de {i} sur {n}…",
  "Apply to 1 photo": "Appliquer à 1 photo",
  "Apply to {n} photos": "Appliquer à {n} photos",
  "Download all (.zip)": "Tout télécharger (.zip)",
  "Save to Photos": "Enregistrer dans Photos",
  "Download JPEG": "Télécharger le JPEG",
  "Start over": "Recommencer",
  "Choose a LUT first.": "Choisissez d'abord une LUT.",
  "Download": "Télécharger",

  /* ---------- Home ---------- */
  "Turn a phone-app preset into a LUT and a Lightroom profile.":
    "Transformez un préréglage d'app mobile en LUT et en profil Lightroom.",
  "Rebuild a film look profile (.dcp) for your new camera.":
    "Refaites un profil de rendu film (.dcp) pour votre nouvel appareil.",
  "Put a LUT on a batch of photos and get JPEGs back.": "Appliquez une LUT à un lot de photos et récupérez des JPEG.",
  "Everything you've made, saved on this device.": "Tout ce que vous avez créé, enregistré sur cet appareil.",
  "Save the blank chart": "Enregistrez la charte vierge",
  "15,625 colour patches covering every mix of red, green and blue.":
    "15 625 pastilles de couleur qui couvrent tous les mélanges de rouge, de vert et de bleu.",
  "Run it through your preset": "Passez-la dans votre préréglage",
  "Open it in your phone app, apply the preset at full strength, export at full size.":
    "Ouvrez-la dans votre app mobile, appliquez le préréglage à pleine intensité, exportez en pleine taille.",
  "Drop the export back": "Déposez l'export ici",
  "Each patch becomes one point of the LUT. Download a .cube or a Lightroom profile and use it anywhere.":
    "Chaque pastille devient un point de la LUT. Téléchargez un .cube ou un profil Lightroom et utilisez-le partout.",
  "Keep the look.": "Gardez le rendu.",
  "Take it anywhere.": "Emportez-le partout.",
  "Promises": "Engagements",
  "Nothing uploaded": "Rien n'est téléversé",
  "Works offline": "Fonctionne hors ligne",
  "Free, no account": "Gratuit, sans compte",
  "Open LUT Studio": "Ouvrir le Studio LUT",
  "Compare the blank chart with the same chart through a film preset":
    "Comparer la charte vierge avec la même charte passée dans un préréglage film",
  "The colour chart before and after a faded film preset. Drag to compare.":
    "La charte de couleurs avant et après un préréglage film délavé. Faites glisser pour comparer.",
  "Your look in every app and every camera.": "Votre rendu dans toutes les apps et tous les appareils.",
  "How LUT Studio works": "Comment fonctionne le Studio LUT",
  "Three steps, about two minutes.": "Trois étapes, environ deux minutes.",
  "Before you share": "Avant de partager",
  "From the same family of apps.": "De la même famille d'apps.",
  "Blur faces and plates, resize and compress before you post. It also takes the location out of photos straight from your phone.":
    "Floutez visages et plaques, redimensionnez et compressez avant de publier. Il retire aussi la position des photos qui sortent de votre téléphone.",
  "{b} Your photos, LUTs and profiles are read and written on this device.":
    "{b} Vos photos, LUT et profils sont lus et écrits sur cet appareil.",
  "Nothing is uploaded.": "Rien n'est téléversé.",
  "{b} Install it like an app and turn the wifi off.": "{b} Installez-le comme une app et coupez le Wi-Fi.",
  "Works offline.": "Fonctionne hors ligne.",
  "How it works": "Comment ça marche",

  /* ---------- LUT Studio ---------- */
  "Bake a phone preset into a LUT and a Lightroom profile, even one you can't export or from an app that no longer exists.":
    "Figez un préréglage mobile dans une LUT et un profil Lightroom, même s'il n'est pas exportable ou vient d'une app disparue.",
  "Get the chart": "Obtenez la charte",
  "Open it in your phone app, apply the preset, export it.":
    "Ouvrez-la dans votre app mobile, appliquez le préréglage, exportez-la.",
  "If you chose Save Image, the chart is in Photos.": "Si vous avez choisi Enregistrer l'image, la charte est dans Photos.",
  "Couldn't open the share sheet. Use Save to Files instead.":
    "Impossible d'ouvrir le menu de partage. Utilisez plutôt Enregistrer dans Fichiers.",
  "Save to Files": "Enregistrer dans Fichiers",
  "Save chart (PNG)": "Enregistrer la charte (PNG)",
  "Save as JPEG": "Enregistrer en JPEG",
  "Save to Photos opens the share sheet: choose Save Image.":
    "Enregistrer dans Photos ouvre le menu de partage : choisissez Enregistrer l'image.",
  "{size}×{size} px, sRGB. Use the JPEG only if your app won't open PNG.":
    "{size}×{size} px, sRGB. Prenez le JPEG seulement si votre app n'ouvre pas le PNG.",
  "For an accurate LUT": "Pour une LUT fidèle",
  "Apply the preset at full strength, with no other edits.": "Appliquez le préréglage à pleine intensité, sans autre retouche.",
  "Export at full size and don't crop into the colour patches. A frame the app adds, or a slight crop into the grey border, is fine: RAWDaddy finds the chart.":
    "Exportez en pleine taille sans rogner les pastilles de couleur. Un cadre ajouté par l'app ou un léger recadrage dans la bordure grise, ça va : RAWDaddy trouve la charte.",
  "Bring the export back as the original file, by AirDrop, Files or a cable. Messaging apps shrink and recompress it. If your phone's photo picker offers a size, choose Actual Size.":
    "Rapportez l'export en fichier original, par AirDrop, Fichiers ou câble. Les apps de messagerie le réduisent et le recompressent. Si le sélecteur de photos propose une taille, choisissez Taille réelle.",
  "A LUT holds colour only. Grain, vignettes and sharpening don't carry over.":
    "Une LUT ne garde que la couleur. Le grain, le vignettage et l'accentuation ne suivent pas.",
  "Posting the edited photos? Strip their location and camera details first with {app}.":
    "Vous publiez les photos retouchées ? Retirez d'abord leur position et les infos de l'appareil avec {app}.",
  "Drop your edited charts": "Déposez vos chartes retouchées",
  "Add your edited charts": "Ajoutez vos chartes retouchées",
  "Drop exported charts here": "Déposez les chartes exportées ici",
  "JPEG, PNG, WebP or TIFF. Several at once is fine.": "JPEG, PNG, WebP ou TIFF. Plusieurs à la fois, c'est correct.",
  "Pick them from Photos or Files. Several at once is fine.":
    "Choisissez-les dans Photos ou Fichiers. Plusieurs à la fois, c'est correct.",
  "Choose files": "Choisir des fichiers",
  "Each export becomes a {n}-point LUT.": "Chaque export devient une LUT de {n} points.",
  "Change size": "Changer la taille",
  "Reading {i} of {n}…": "Lecture de {i} sur {n}…",
  "1 LUT ready": "1 LUT prête",
  "{n} LUTs ready": "{n} LUT prêtes",
  "Clear list": "Vider la liste",
  "The zip holds each LUT as a .cube and a Lightroom profile.":
    "Le zip contient chaque LUT en .cube et en profil Lightroom.",
  "Using your LUT": "Utiliser votre LUT",
  "Lightroom Classic:": "Lightroom Classic :",
  "download the Lightroom profile (.xmp). In Develop, open the Profile Browser, click + and choose Import Profiles. It appears under RAWDaddy, with its own Amount slider.":
    "téléchargez le profil Lightroom (.xmp). Dans Développement, ouvrez le navigateur de profils, cliquez sur + et choisissez Importer des profils. Il apparaît sous RAWDaddy, avec son propre curseur Valeur.",
  "Lightroom (mobile and desktop):": "Lightroom (mobile et bureau) :",
  "import the .xmp file like a photo, from the + menu. It lands in Profiles, under RAWDaddy.":
    "importez le fichier .xmp comme une photo, depuis le menu +. Il arrive dans Profils, sous RAWDaddy.",
  "Photoshop:": "Photoshop :",
  "add a Color Lookup adjustment layer and load the .cube as a 3D LUT. Camera Raw takes the .xmp profile too.":
    "ajoutez un calque de réglage Correspondance de la couleur et chargez le .cube comme LUT 3D. Camera Raw accepte aussi le profil .xmp.",
  "Video editors": "Logiciels vidéo",
  "(Resolve, Premiere, Final Cut): import the .cube as a LUT. Some apps want .3dl or a HALD image: they're under Other formats.":
    "(Resolve, Premiere, Final Cut) : importez le .cube comme LUT. Certaines apps veulent du .3dl ou une image HALD : ils sont dans Autres formats.",
  "Want it on many photos at once? {link} takes your saved LUTs.":
    "Vous la voulez sur plusieurs photos d'un coup ? {link} utilise vos LUT enregistrées.",
  "Reading…": "Lecture…",
  "Couldn't read it": "Lecture impossible",
  "Ready, with warnings": "Prête, avec des avertissements",
  "Ready": "Prête",
  "LUT name": "Nom de la LUT",
  "Rename": "Renommer",
  "Saved to My LUTs": "Enregistrée dans Mes LUT",
  "Save to My LUTs": "Enregistrer dans Mes LUT",

  /* ---------- Camera profiles ---------- */
  "Excellent": "Excellent",
  "Good": "Bon",
  "Rough": "Approximatif",
  "None of those are Adobe Standard profiles.": "Aucun de ces fichiers n'est un profil Adobe Standard.",
  "Those cameras are already added.": "Ces appareils sont déjà ajoutés.",
  "Added 1 look version.": "1 version du rendu ajoutée.",
  "Added {n} look versions.": "{n} versions du rendu ajoutées.",
  "1 Adobe Standard profile was moved to step 2.": "1 profil Adobe Standard a été déplacé à l'étape 2.",
  "{n} Adobe Standard profiles were moved to step 2.": "{n} profils Adobe Standard ont été déplacés à l'étape 2.",
  "{n} already added.": "{n} déjà ajoutés.",
  "1 file isn't a camera profile.": "1 fichier n'est pas un profil d'appareil.",
  "{n} files aren't camera profiles.": "{n} fichiers ne sont pas des profils d'appareil.",
  "There were no .dcp files in that selection.": "Cette sélection ne contenait aucun fichier .dcp.",
  "This browser won't open that folder directly. Use Add files: open the folder, select all (⌘A or Ctrl+A) and choose Open.":
    "Ce navigateur refuse d'ouvrir ce dossier directement. Utilisez Ajouter des fichiers : ouvrez le dossier, sélectionnez tout (⌘A ou Ctrl+A) et choisissez Ouvrir.",
  "Couldn't read that folder. Choose it again.": "Impossible de lire ce dossier. Choisissez-le de nouveau.",
  "Analysing {look}": "Analyse de {look}",
  "the version made for {camera}": "la version faite pour {camera}",
  "{look}: accuracy check {de} ΔE · {grade}": "{look} : contrôle de fidélité {de} ΔE · {grade}",
  "the version made for {camera} · 95% of colours within {de} ΔE":
    "la version faite pour {camera} · 95 % des couleurs à moins de {de} ΔE",
  "Couldn't analyse {look} ({camera})": "Impossible d'analyser {look} ({camera})",
  "{look}: the pack already has a version for this camera": "{look} : le pack a déjà une version pour cet appareil",
  "{look} · from the {camera} version": "{look} · à partir de la version {camera}",
  "Converting…": "Conversion…",
  "Convert {n} looks for 1 camera": "Convertir {n} rendus pour 1 appareil",
  "Convert {n} looks for {c} cameras": "Convertir {n} rendus pour {c} appareils",
  "Convert {n} looks": "Convertir {n} rendus",
  "Convert the look for 1 camera": "Convertir le rendu pour 1 appareil",
  "Convert the look for {c} cameras": "Convertir le rendu pour {c} appareils",
  "Convert the look": "Convertir le rendu",
  "Use your film look profiles on a new camera.": "Utilisez vos profils de rendu film sur un nouvel appareil.",
  "New camera, and Lightroom says your film look's camera profile is missing? Rebuild the look profile (.dcp) for the new body, like a film pack that stopped at your old one. The converted profile keeps its original name, so presets that ask for it work again.":
    "Nouvel appareil, et Lightroom indique que le profil de votre rendu film est manquant ? Refaites le profil de rendu (.dcp) pour le nouveau boîtier, comme pour un pack film qui s'arrêtait à votre ancien. Le profil converti garde son nom d'origine : les préréglages qui l'utilisent fonctionnent de nouveau.",
  "Use this on the computer where Lightroom Classic or Camera Raw is installed: it needs Adobe's profiles from there. Everything runs in this browser; no profile is uploaded.":
    "Faites-le sur l'ordinateur où Lightroom Classic ou Camera Raw est installé : il faut les profils d'Adobe qui s'y trouvent. Tout se passe dans ce navigateur ; aucun profil n'est téléversé.",
  "Add your looks": "Ajoutez vos rendus",
  "Add look profiles": "Ajouter des profils de rendu",
  "Add a folder": "Ajouter un dossier",
  "The .dcp files of the look you want on a new camera. If the pack has versions for several cameras, add them all: each new camera is built from the closest match.":
    "Les fichiers .dcp du rendu que vous voulez sur un nouvel appareil. Si le pack a des versions pour plusieurs appareils, ajoutez-les toutes : chaque nouvel appareil part de la plus proche.",
  "Made for {cameras}": "Fait pour {cameras}",
  "needs the Adobe Standard profile for one of these (step 2)": "il faut le profil Adobe Standard de l'un d'eux (étape 2)",
  "Add Adobe Standard profiles": "Ajoutez les profils Adobe Standard",
  "Choose the folder": "Choisir le dossier",
  "Add files": "Ajouter des fichiers",
  "Last time you used the {folder} folder.": "La dernière fois, vous avez utilisé le dossier {folder}.",
  "Copy": "Copier",
  "Copied": "Copié",
  "In the folder picker, paste that path in the address bar.": "Dans le sélecteur de dossier, collez ce chemin dans la barre d'adresse.",
  "Use it again": "Le réutiliser",
  "Forget it": "L'oublier",
  "The look is measured against Adobe Standard for its own camera, then laid over Adobe Standard for each new one. They come with Lightroom Classic and Camera Raw. Choose the whole folder:":
    "Le rendu est mesuré par rapport à l'Adobe Standard de son propre appareil, puis posé sur l'Adobe Standard de chaque nouvel appareil. Ces profils viennent avec Lightroom Classic et Camera Raw. Choisissez le dossier au complet :",
  "In the folder picker, press ⇧⌘G and paste that path.": "Dans le sélecteur de dossier, appuyez sur ⇧⌘G et collez ce chemin.",
  "This browser remembers the folder, so next time it's one click. It reads the file names now and only opens the profiles a conversion needs.":
    "Ce navigateur se souvient du dossier : la prochaine fois, c'est un clic. Il lit maintenant les noms de fichiers et n'ouvre que les profils dont une conversion a besoin.",
  "Your browser may ask to confirm reading the folder. It reads the file names now and only opens the profiles a conversion needs.":
    "Votre navigateur peut demander de confirmer la lecture du dossier. Il lit maintenant les noms de fichiers et n'ouvre que les profils dont une conversion a besoin.",
  "1 camera with an Adobe Standard profile.": "1 appareil avec un profil Adobe Standard.",
  "{n} cameras with Adobe Standard profiles.": "{n} appareils avec des profils Adobe Standard.",
  "Missing for: {cameras}.": "Manquant pour : {cameras}.",
  "Pick the new cameras": "Choisissez les nouveaux appareils",
  "{n} chosen": "{n} choisis",
  "The cameras appear here once step 2 is done.": "Les appareils s'affichent ici une fois l'étape 2 faite.",
  "Search cameras": "Rechercher un appareil",
  "Search, e.g. X-T5 or Z 8": "Rechercher, p. ex. X-T5 ou Z 8",
  "has the look": "a déjà le rendu",
  "No camera matches “{q}”.": "Aucun appareil ne correspond à « {q} ».",
  "Convert from the version made for": "Convertir à partir de la version faite pour",
  "The closest match (recommended)": "La plus proche (recommandé)",
  "Convert": "Convertir",
  "Start with step 1: add a look.": "Commencez par l'étape 1 : ajoutez un rendu.",
  "Step 2: add the Adobe Standard profile for the camera the look was made for.":
    "Étape 2 : ajoutez le profil Adobe Standard de l'appareil pour lequel le rendu a été fait.",
  "Step 3: pick at least one new camera.": "Étape 3 : choisissez au moins un nouvel appareil.",
  "Conversion progress": "Progression de la conversion",
  "Inverting Adobe Standard's calibration": "Inversion de l'étalonnage Adobe Standard",
  "Fitting the new look table": "Ajustement de la nouvelle table de rendu",
  "Checking accuracy": "Contrôle de la fidélité",
  "Nothing was converted": "Rien n'a été converti",
  "1 profile ready": "1 profil prêt",
  "{n} profiles ready": "{n} profils prêts",
  "{n} skipped": "{n} ignorés",
  "{n} failed": "{n} en échec",
  "Checked: valid DCP · built from the {camera} version": "Vérifié : DCP valide · fait à partir de la version {camera}",
  "Download .dcp": "Télécharger le .dcp",
  "A camera profile applies its steps in order: camera matrices, then a calibration table, then the look table, then a tone curve. Look makers build on Adobe Standard, so a look can be measured as what it does on top of Adobe Standard's calibration.":
    "Un profil d'appareil applique ses étapes dans l'ordre : matrices de l'appareil, table d'étalonnage, table de rendu, puis courbe de tons. Les créateurs de rendus partent d'Adobe Standard ; un rendu se mesure donc comme ce qu'il ajoute à l'étalonnage Adobe Standard.",
  "RAWDaddy inverts Adobe Standard's calibration for the look's own camera, measures what the look does to every colour, and fits a new look table over 200,000 sample colours. The new profile is the new camera's Adobe Standard (its matrices and calibration) with that table and the look's own tone curve.":
    "RAWDaddy inverse l'étalonnage Adobe Standard de l'appareil d'origine du rendu, mesure l'effet du rendu sur chaque couleur et ajuste une nouvelle table de rendu sur 200 000 couleurs d'échantillon. Le nouveau profil, c'est l'Adobe Standard du nouvel appareil (ses matrices et son étalonnage) avec cette table et la courbe de tons du rendu.",
  "The accuracy check rebuilds the look for its own camera and compares it with the original across 40,000 colours. Under about 1 ΔE is invisible side by side.":
    "Le contrôle de fidélité refait le rendu pour son propre appareil et le compare à l'original sur 40 000 couleurs. Sous environ 1 ΔE, la différence est invisible côte à côte.",
  "The method comes from Extra Sauce; this is a port that runs in the browser.":
    "La méthode vient d'Extra Sauce ; ceci en est un portage qui fonctionne dans le navigateur.",
  "Shadows": "Ombres",
  "Midtones": "Tons moyens",
  "Highlights": "Hautes lumières",
  "Install on a Mac": "Installer sur un Mac",
  "In Finder, choose Go › Go to Folder (⇧⌘G).": "Dans le Finder, choisissez Aller › Aller au dossier (⇧⌘G).",
  "Paste {path}": "Collez {path}",
  "Drop the .dcp files in (a subfolder is fine).": "Déposez-y les fichiers .dcp (un sous-dossier, ça va).",
  "Restart Lightroom.": "Redémarrez Lightroom.",
  "Install on Windows": "Installer sous Windows",
  "Press Windows + R.": "Appuyez sur Windows + R.",
  "The look shows up in Lightroom's profile browser under its original name, for the new camera's raw files.":
    "Le rendu apparaît dans le navigateur de profils de Lightroom sous son nom d'origine, pour les fichiers RAW du nouvel appareil.",

  /* ---------- My LUTs ---------- */
  "Saved in this browser on this device. Clearing site data removes them, so keep a backup.":
    "Enregistrées dans ce navigateur, sur cet appareil. Effacer les données du site les supprime : gardez une sauvegarde.",
  "Download backup": "Télécharger une sauvegarde",
  "Restore backup": "Restaurer une sauvegarde",
  "Everything in that backup is already here.": "Tout ce que contient cette sauvegarde est déjà ici.",
  "Restored 1 LUT.": "1 LUT restaurée.",
  "Restored {n} LUTs.": "{n} LUT restaurées.",
  "Couldn't read that backup.": "Impossible de lire cette sauvegarde.",
  "No LUTs yet": "Aucune LUT pour l'instant",
  "LUTs you make in LUT Studio are saved here.": "Les LUT que vous créez dans le Studio LUT sont enregistrées ici.",
  "Click a name to rename it. Open a LUT for its downloads, preview and Fujifilm recipe.":
    "Cliquez sur un nom pour le changer. Ouvrez une LUT pour ses téléchargements, son aperçu et sa recette Fujifilm.",
  "Close {name}": "Fermer {name}",
  "Open {name}": "Ouvrir {name}",
  "1 warning": "1 avertissement",
  "{n} warnings": "{n} avertissements",
  "Close": "Fermer",
  "Open": "Ouvrir",
  "Delete for good": "Supprimer pour de bon",
  "Keep it": "La garder",
  "Delete": "Supprimer",

  /* ---------- Settings ---------- */
  "LUT size, saving, language, appearance and the data kept on this device.":
    "Taille des LUT, enregistrement, langue, apparence et données gardées sur cet appareil.",
  "LUT size": "Taille des LUT",
  "Points per side of the .cube. 33 suits almost everything. 65 is smoother but some apps reject it; 17 is for apps with small limits. Lightroom profiles always use up to 32.":
    "Points par côté du .cube. 33 convient à presque tout. 65 est plus doux, mais certaines apps le refusent ; 17 est pour les apps aux limites serrées. Les profils Lightroom utilisent toujours 32 au maximum.",
  "Save new LUTs to My LUTs": "Enregistrer les nouvelles LUT dans Mes LUT",
  "Keep every LUT you make on this device automatically.": "Garder automatiquement sur cet appareil chaque LUT que vous créez.",
  "Save automatically": "Enregistrer automatiquement",
  "Automatically": "Automatiquement",
  "Only when I ask": "Seulement quand je le demande",
  "Appearance": "Apparence",
  "Both themes sit on near-neutral grey, so the interface never tints how you judge colour.":
    "Les deux thèmes reposent sur un gris presque neutre : l'interface ne teinte jamais votre jugement des couleurs.",
  "Match my device": "Comme mon appareil",
  "Light": "Clair",
  "Dark": "Sombre",
  "Install the app": "Installer l'app",
  "Installed. RAWDaddy opens like any other app and works offline.":
    "Installée. RAWDaddy s'ouvre comme n'importe quelle app et fonctionne hors ligne.",
  "In Safari, tap the Share button, then Add to Home Screen. It then opens like an app and works offline.":
    "Dans Safari, touchez le bouton Partager, puis Sur l'écran d'accueil. Il s'ouvre ensuite comme une app et fonctionne hors ligne.",
  "Put RAWDaddy on your home screen or dock. It opens like any other app and works offline.":
    "Mettez RAWDaddy sur votre écran d'accueil ou dans le Dock. Il s'ouvre comme n'importe quelle app et fonctionne hors ligne.",
  "Use your browser's menu: Install app, or Add to Home Screen. It then works offline.":
    "Passez par le menu de votre navigateur : Installer l'app, ou Ajouter à l'écran d'accueil. Il fonctionne ensuite hors ligne.",
  "Install RAWDaddy": "Installer RAWDaddy",
  "Stored data": "Données stockées",
  "Checking…": "Vérification…",
  "1 LUT saved in this browser.": "1 LUT enregistrée dans ce navigateur.",
  "{n} LUTs saved in this browser.": "{n} LUT enregistrées dans ce navigateur.",
  "Images you drop in are never stored or uploaded.": "Les images que vous déposez ne sont jamais stockées ni téléversées.",
  "Delete every saved LUT? This can't be undone.": "Supprimer toutes les LUT enregistrées ? C'est irréversible.",
  "Delete all": "Tout supprimer",
  "Cancel": "Annuler",
  "Delete all saved LUTs": "Supprimer toutes les LUT enregistrées",
};

export const FR: Record<string, string> = Object.fromEntries(Object.entries({ ...RAW, ...FR_WORKSPACE }).map(([k, v]) => [k, nbsp(v)]));
