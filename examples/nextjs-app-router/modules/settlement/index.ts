// Public feature-module barrel for settlement checkout.
// Route files (`app/*`) and sibling modules must import strictly from this entrypoint.

export {
  VendorCheckout,
  type VendorCheckoutProps,
} from "./components/vendor-checkout";
export {
  SETTLEMENT_EVENTS,
  type SettlementEventName,
  type SettlementEventPayloads,
} from "./constants/analytics";
