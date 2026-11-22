import { KeyLossLinkView } from '../features/key-loss';

export function KeyLossDeclarePage() {
  return <KeyLossLinkView mode="declare" />;
}

export function KeyLossCancelPage() {
  return <KeyLossLinkView mode="cancel" />;
}
