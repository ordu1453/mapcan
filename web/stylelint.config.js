// The styles take their colours, text sizes, radii and gaps from the design system (DESIGN.md, src/tokens.css).
const SPACE = "-?(0|2px|4px|8px|12px|16px|24px|32px|40px|48px)|auto|-1px|0?\\.\\d+em";
const spacing = new RegExp(`^(${SPACE})(\\s+(${SPACE}))*$`);

export default {
  rules: {
    "color-no-hex": true,
    "color-named": "never",
    "function-disallowed-list": ["rgb", "rgba", "hsl", "hsla"],
    "declaration-property-value-allowed-list": {
      "font-size": [/^var\(--text-(s|m|l|xl)\)$/, "inherit"],
      "font-weight": ["400", "600", "800", "inherit"],          // 800: the wordmark
      "/^border.*radius$/": [/^(0|50%|var\(--radius\)|calc\(var\(--radius\) - 1px\)|\s)+$/],
      "/^(padding|margin|gap|row-gap|column-gap)/": [spacing],
    },
  },
  overrides: [{ files: ["src/tokens.css"], rules: { "color-no-hex": null, "function-disallowed-list": null } }],
};
