import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

import { typographyUtilities } from "./design-utilities.generated";
const merge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [{ text: [...typographyUtilities] }],
      h: [{ "h-ds": ["control-sm", "control-md", "control-lg"] }],
      rounded: [
        { "rounded-ds": ["none", "xs", "sm", "md", "lg", "xl", "full"] },
      ],
    },
  },
});
export function cn(...inputs: ClassValue[]) {
  return merge(clsx(inputs));
}
