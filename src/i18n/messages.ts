/**
 * Messages the engines write in English (chart warnings and notes, decode and profile errors).
 * The page shows them through useMsg(), which looks them up here, numbers included.
 * Listed with k() so the i18n test checks every one has a French and a Chinese version.
 */
import { k } from ".";

export const ENGINE_MESSAGES = [
  // chart reading (engine/lut.ts)
  k("It's {w}×{h}, and the whole chart couldn't be found in it. Was it cropped? Export the whole chart."),
  k("Part of the chart's colour patches are cut off. Export the whole chart, without cropping."),
  k("The chart's edge was cropped a little. All the patches are there, so the LUT isn't affected."),
  k("Found the chart inside a larger image (the app may have added a frame) and read it from there."),
  k("The export was stretched {n}%; corrected for it."),
  k("Exported at {w}px instead of {size}px; scaled to match."),
  k("The chart is {n}px instead of {size}px; scaled to match."),
  k("The export is quite small, so patches blur into each other. Export at full size if the app allows it."),
  k("Too little of the grey border is left to check for a vignette or grain."),
  k("Part of the grey border was cut off, so the vignette and grain checks used the edges that are left."),
  k("The border isn't even (it varies by {n}/255), so the preset probably adds a vignette or light leak. The LUT holds the colour only; add the vignette back with your editor's sliders."),
  k("The border is grainy, so the preset probably adds grain. The LUT ignores grain; use your editor's grain slider for that."),
  k("The patches aren't clean: they look blurred, sharpened or slightly misaligned. Export the chart at full size, with no other edits, for the most accurate LUT."),
  k("This looks almost identical to the blank chart. Was the preset applied?"),
  k("Not a valid 3D .cube file."),
  k("Converted from {name} to sRGB."),
  // decoding (lib/decode.ts)
  k("This browser can't give us a canvas to read the image."),
  k("That TIFF has no image inside."),
  k("This browser can't open HEIC files. Export the chart from the app as JPEG or PNG instead."),
  k("Couldn't open this file as an image. Use a JPEG, PNG, WebP or TIFF export."),
  // profiles (engine/dcp)
  k("This isn't a DCP camera profile."),
  k("This DCP file is damaged."),
  k("This DCP file uses a data type it shouldn't."),
  k("Not a camera profile: there's no profile name or camera model inside."),
  k("Couldn't analyse this profile ({why})."),
  k("The profile worker stopped."),
  k("The camera model inside doesn't match."),
  k("The profile name inside doesn't match."),
  k("The colour matrix is missing."),
  k("The look table size is wrong."),
  k("The look table is incomplete."),
  k("The look table has invalid numbers."),
  k("The look table encoding is wrong."),
  k("The tone curve is missing."),
  k("The tone curve is malformed."),
  // other
  k("Keep the look. Take it anywhere."),
  k("That file isn't a RAWDaddy backup."),
  k("The processing worker crashed."),
  k("JPEG encoding failed."),
];
