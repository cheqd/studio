# Presentation verification

`POST /presentation/verify` checks a presentation against what the **verifier** expects, not against what the
presentation says about itself.

On both engines `challenge` and `verifierDid` (body) are optional and are checked when supplied:

- `challenge` is the value the verifier issued to the holder for this exchange. A presentation made for another
  challenge fails. Without one, the Credo engine checks the presentation against its own nonce (Credo reads no
  presentation without one), which binds nothing, and the result carries a warning: "No challenge was supplied, so the
  presentation was not checked against one". Pass the challenge you issued to prevent replay.
- `verifierDid` is the domain the presentation was made for (its audience). A presentation made for another domain
  fails; without it the audience is not checked.

`POST /presentation/create` accepts an optional `challenge`, which is signed into the presentation as its nonce.

A presentation whose credentials were issued by an identifier created on the Credo engine is verified by Credo, as is
any presentation from a customer served by the Credo engine; others use the legacy engine.

## Holder binding

Credo's own presentation verification, as vendored here, checks that the key that signed the presentation is the
presentation's holder, and that the signer is one of the credential subjects of each credential it carries (for both
JWT and JSON-LD presentations). Studio adds no check of its own. This was established by reading the vendored code and
is covered by Studio's tests only through a fake engine; it has not been exercised against a real ledger.
