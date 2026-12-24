import {
  defineAnalyticsTaxonomy,
  type TaxonomyEventName,
} from "@abeta.dev/analytics";

export const SETTLEMENT_EVENTS = defineAnalyticsTaxonomy({
  TAX_REGIME_SWITCHED: "settlement_tax_regime_switched",
  PAYOUT_CONFIRMED: "settlement_payout_confirmed",
  PAYOUT_RESET: "settlement_payout_reset",
});

export type SettlementEventName = TaxonomyEventName<typeof SETTLEMENT_EVENTS>;

export type SettlementEventPayloads = {
  [SETTLEMENT_EVENTS.TAX_REGIME_SWITCHED]: {
    regime: "intra_state" | "inter_state";
  };
  [SETTLEMENT_EVENTS.PAYOUT_CONFIRMED]: {
    regime: "intra_state" | "inter_state";
    amountInr: number;
  };
  [SETTLEMENT_EVENTS.PAYOUT_RESET]: undefined;
};
