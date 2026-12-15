import { COINGECKO_API_URL, GECKOTERMINAL_URL } from "@long-tail/core";

/** FR-006: on every rendered and exported report. */
export const ATTRIBUTION = {
  text: "Data provided by CoinGecko (https://www.coingecko.com/en/api). On-chain data provided by GeckoTerminal (https://www.geckoterminal.com).",
  links: { coingecko: COINGECKO_API_URL, geckoterminal: GECKOTERMINAL_URL },
} as const;

export interface Attribution {
  text: string;
  links: { coingecko: string; geckoterminal: string };
}
