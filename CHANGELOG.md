# Changelog

## [3.22.2-develop.5](https://github.com/cheqd/studio/compare/3.22.2-develop.4...3.22.2-develop.5) (2026-12-14)

## [3.22.2-develop.4](https://github.com/cheqd/studio/compare/3.22.2-develop.3...3.22.2-develop.4) (2026-12-14)

## [3.22.2-develop.3](https://github.com/cheqd/studio/compare/3.22.2-develop.2...3.22.2-develop.3) (2026-12-13)

## [3.22.2-develop.2](https://github.com/cheqd/studio/compare/3.22.2-develop.1...3.22.2-develop.2) (2026-12-13)

## [3.22.2-develop.1](https://github.com/cheqd/studio/compare/3.22.1...3.22.2-develop.1) (2026-12-13)

## [3.22.1](https://github.com/cheqd/studio/compare/3.22.0...3.22.1) (2026-12-11)

### Bug Fixes

* answer caller-fixable failures with 4xx and 503, not 500 ([56347b5](https://github.com/cheqd/studio/commit/56347b588a2d587eb738c4bc02428d85e6164472))
* answer caller-fixable failures with 4xx and 503, not 500 ([#987](https://github.com/cheqd/studio/issues/987)) ([6e9e484](https://github.com/cheqd/studio/commit/6e9e4842b6cf98821a42c3ebe080cdc749f2187b)), closes [cheqd/studio-portal#362](https://github.com/cheqd/studio-portal/issues/362)

## [3.22.1-develop.2](https://github.com/cheqd/studio/compare/3.22.1-develop.1...3.22.1-develop.2) (2026-12-11)

### Bug Fixes

* answer caller-fixable failures with 4xx and 503, not 500 ([56347b5](https://github.com/cheqd/studio/commit/56347b588a2d587eb738c4bc02428d85e6164472))
* answer caller-fixable failures with 4xx and 503, not 500 ([#987](https://github.com/cheqd/studio/issues/987)) ([6e9e484](https://github.com/cheqd/studio/commit/6e9e4842b6cf98821a42c3ebe080cdc749f2187b)), closes [cheqd/studio-portal#362](https://github.com/cheqd/studio-portal/issues/362)

## [3.22.1-develop.1](https://github.com/cheqd/studio/compare/3.22.0...3.22.1-develop.1) (2026-12-11)

## [3.22.0](https://github.com/cheqd/studio/compare/3.21.4...3.22.0) (2026-12-10)

### Features

* **account:** record a new account's source after sign-up ([#868](https://github.com/cheqd/studio/issues/868)) ([f641aec](https://github.com/cheqd/studio/commit/f641aec0b13724e052df18d2157caba1b71d3051))
* **account:** record a new account's source after sign-up ([#868](https://github.com/cheqd/studio/issues/868)) ([#973](https://github.com/cheqd/studio/issues/973)) ([618551f](https://github.com/cheqd/studio/commit/618551f1a20c5ca0e0a99b97e2b6f60c99fff156)), closes [cheqd/studio-portal#353](https://github.com/cheqd/studio-portal/issues/353) [cheqd/product-docs#97](https://github.com/cheqd/product-docs/issues/97)
* **agents:** add tables for keys agents hold themselves ([5dd61e5](https://github.com/cheqd/studio/commit/5dd61e56150f2bf72c1e8ea21b230e9055a55232))
* **agents:** complete the AP2 open mandate check ([bc737ae](https://github.com/cheqd/studio/commit/bc737aea16ba4f14cbf984341657e96f99ff472c))
* **agents:** drop the untested label from KYA-OS delegations ([7649050](https://github.com/cheqd/studio/commit/764905037020c08b19545d59538ac05c7da9a6fc))
* **agents:** drop the untested label from KYA-OS delegations ([#983](https://github.com/cheqd/studio/issues/983)) ([33d6cbd](https://github.com/cheqd/studio/commit/33d6cbd64556c8f2d68d34787364a07b9ae2ab2a)), closes [cheqd/studio-portal#359](https://github.com/cheqd/studio-portal/issues/359)
* **agents:** issue delegations KYA-OS accepts, and complete the AP2 mandate check ([#954](https://github.com/cheqd/studio/issues/954)) ([05f7294](https://github.com/cheqd/studio/commit/05f7294d92d43bcfb7cb0e64d9d215d9335e692d))
* **agents:** issue KYA-OS delegations its verifier accepts ([fc15a46](https://github.com/cheqd/studio/commit/fc15a46722677f4d6b1f2b67b6697848ce41d1ce))
* **agents:** let an agent register its own keys and be bound to them ([b539b8e](https://github.com/cheqd/studio/commit/b539b8ef23041b06f126d59fc4332175dfaef45b))
* **agents:** list replaced own keys, and say null boundKey is unbound ([5abf1e8](https://github.com/cheqd/studio/commit/5abf1e871195afb6efc3dd0de0a21bf7eb63560c))
* **agents:** list replaced own keys, and say null boundKey is unbound ([#974](https://github.com/cheqd/studio/issues/974)) ([f00c234](https://github.com/cheqd/studio/commit/f00c234a62bef5738e01632ce24431edddcfde0d)), closes [#349](https://github.com/cheqd/studio/issues/349)
* **agents:** say which key each listed grant is bound to ([ac95deb](https://github.com/cheqd/studio/commit/ac95deb8425207368ae1b315daf4e3f35e8dfbd8))
* **credentials:** add signed Bitstring revocation lists ([50c42a1](https://github.com/cheqd/studio/commit/50c42a15005515de418f08dc96aea67a1770abe1))
* let agents register their own keys for delegations and mandates ([#969](https://github.com/cheqd/studio/issues/969)) ([f8ca1d6](https://github.com/cheqd/studio/commit/f8ca1d6830236587a76c850e30768fa72d9390a2)), closes [#954](https://github.com/cheqd/studio/issues/954)

### Bug Fixes

* **agents:** close gaps in the AP2 open mandate check ([43ab6f3](https://github.com/cheqd/studio/commit/43ab6f379c7606630419a47158761eb678bcd676))
* **agents:** keep delegation status lists intact and verifiable ([b36ae0a](https://github.com/cheqd/studio/commit/b36ae0a6335b936fc4fe69a82790f667be05a674))
* **agents:** keep delegations usable through an issuer key change ([e48ccef](https://github.com/cheqd/studio/commit/e48ccefc79eb14e908e8aa7f3c883ffc0227dd3e))
* **agents:** keep grants off a replaced agent key and list what names it ([92ddb4a](https://github.com/cheqd/studio/commit/92ddb4a441f3065e2d8ad0f36862d73b0e27d2dd))
* **agents:** read an agent's key in one spelling and refuse weak ones ([3252299](https://github.com/cheqd/studio/commit/3252299df590ffc285e400c08ee462611dcd9df2))

## [3.22.0-develop.3](https://github.com/cheqd/studio/compare/3.22.0-develop.2...3.22.0-develop.3) (2026-12-10)

### Features

* **agents:** list replaced own keys, and say null boundKey is unbound ([5abf1e8](https://github.com/cheqd/studio/commit/5abf1e871195afb6efc3dd0de0a21bf7eb63560c))
* **agents:** list replaced own keys, and say null boundKey is unbound ([#974](https://github.com/cheqd/studio/issues/974)) ([f00c234](https://github.com/cheqd/studio/commit/f00c234a62bef5738e01632ce24431edddcfde0d)), closes [#349](https://github.com/cheqd/studio/issues/349)

## [3.22.0-develop.2](https://github.com/cheqd/studio/compare/3.22.0-develop.1...3.22.0-develop.2) (2026-12-10)

### Features

* **account:** record a new account's source after sign-up ([#868](https://github.com/cheqd/studio/issues/868)) ([f641aec](https://github.com/cheqd/studio/commit/f641aec0b13724e052df18d2157caba1b71d3051))
* **account:** record a new account's source after sign-up ([#868](https://github.com/cheqd/studio/issues/868)) ([#973](https://github.com/cheqd/studio/issues/973)) ([618551f](https://github.com/cheqd/studio/commit/618551f1a20c5ca0e0a99b97e2b6f60c99fff156)), closes [cheqd/studio-portal#353](https://github.com/cheqd/studio-portal/issues/353) [cheqd/product-docs#97](https://github.com/cheqd/product-docs/issues/97)

## [3.22.0-develop.1](https://github.com/cheqd/studio/compare/3.21.4...3.22.0-develop.1) (2026-12-10)

### Features

* **agents:** add tables for keys agents hold themselves ([5dd61e5](https://github.com/cheqd/studio/commit/5dd61e56150f2bf72c1e8ea21b230e9055a55232))
* **agents:** complete the AP2 open mandate check ([bc737ae](https://github.com/cheqd/studio/commit/bc737aea16ba4f14cbf984341657e96f99ff472c))
* **agents:** issue delegations KYA-OS accepts, and complete the AP2 mandate check ([#954](https://github.com/cheqd/studio/issues/954)) ([05f7294](https://github.com/cheqd/studio/commit/05f7294d92d43bcfb7cb0e64d9d215d9335e692d))
* **agents:** issue KYA-OS delegations its verifier accepts ([fc15a46](https://github.com/cheqd/studio/commit/fc15a46722677f4d6b1f2b67b6697848ce41d1ce))
* **agents:** let an agent register its own keys and be bound to them ([b539b8e](https://github.com/cheqd/studio/commit/b539b8ef23041b06f126d59fc4332175dfaef45b))
* **agents:** say which key each listed grant is bound to ([ac95deb](https://github.com/cheqd/studio/commit/ac95deb8425207368ae1b315daf4e3f35e8dfbd8))
* **credentials:** add signed Bitstring revocation lists ([50c42a1](https://github.com/cheqd/studio/commit/50c42a15005515de418f08dc96aea67a1770abe1))
* let agents register their own keys for delegations and mandates ([#969](https://github.com/cheqd/studio/issues/969)) ([f8ca1d6](https://github.com/cheqd/studio/commit/f8ca1d6830236587a76c850e30768fa72d9390a2)), closes [#954](https://github.com/cheqd/studio/issues/954)

### Bug Fixes

* **agents:** close gaps in the AP2 open mandate check ([43ab6f3](https://github.com/cheqd/studio/commit/43ab6f379c7606630419a47158761eb678bcd676))
* **agents:** keep delegation status lists intact and verifiable ([b36ae0a](https://github.com/cheqd/studio/commit/b36ae0a6335b936fc4fe69a82790f667be05a674))
* **agents:** keep delegations usable through an issuer key change ([e48ccef](https://github.com/cheqd/studio/commit/e48ccefc79eb14e908e8aa7f3c883ffc0227dd3e))
* **agents:** keep grants off a replaced agent key and list what names it ([92ddb4a](https://github.com/cheqd/studio/commit/92ddb4a441f3065e2d8ad0f36862d73b0e27d2dd))
* **agents:** read an agent's key in one spelling and refuse weak ones ([3252299](https://github.com/cheqd/studio/commit/3252299df590ffc285e400c08ee462611dcd9df2))

## [3.21.4](https://github.com/cheqd/studio/compare/3.21.3...3.21.4) (2026-12-09)

### Bug Fixes

* mask API keys after creation and accept an apiKeyId ([ae944b6](https://github.com/cheqd/studio/commit/ae944b64586157f97c069c3332b8c41b26104f09))
* mask API keys after creation and accept an apiKeyId ([#970](https://github.com/cheqd/studio/issues/970)) ([3bcaaa5](https://github.com/cheqd/studio/commit/3bcaaa5b9f80e50465138c643e00710e45bf0207))

## [3.21.3](https://github.com/cheqd/studio/compare/3.21.2...3.21.3) (2026-12-09)

### Bug Fixes

* **agents:** answer a repeated key change truthfully, and wait once ([80f69d6](https://github.com/cheqd/studio/commit/80f69d67cf5459e94eac06d30692313926fae564))
* **agents:** change an agent's status one request at a time ([5bbc5ca](https://github.com/cheqd/studio/commit/5bbc5cab98bbbab2d67fa571bae722b944f1dde2))
* **agents:** delete a new key only when it is certainly unused ([0d86fc5](https://github.com/cheqd/studio/commit/0d86fc59a6097b89aadb9c7601bb05efd7b69cb1))
* **agents:** report only a key the customer holds as the new key ([685ce48](https://github.com/cheqd/studio/commit/685ce48ee5ab26a88159853d84ed6ce641b99cf7))
* **agents:** take back a reactivation that was not heard of again ([2f81473](https://github.com/cheqd/studio/commit/2f814739fa5e4d1e52700f8e2deb49eddd448ce0))
* **auth:** give a person without an account the code account_not_ready ([177caa2](https://github.com/cheqd/studio/commit/177caa2ed19ea295e2b7456cc068dd7c72e2dd44))
* **billing:** acknowledge events about a subscription left unapplied ([b15f961](https://github.com/cheqd/studio/commit/b15f96177ff0f597cce062fe9c9ac58cc507e2b9))
* **billing:** acknowledge the cancellation of a deleted account's plan ([e99e9f4](https://github.com/cheqd/studio/commit/e99e9f49c93d9788eaac01f7dabc1b2c18ceecfa))
* **billing:** create a subscription as Stripe has it now ([075ed5f](https://github.com/cheqd/studio/commit/075ed5f3b378ec16ccb74f9396bb0662198ba63c))
* **billing:** refuse a subscription of another Stripe customer ([2280891](https://github.com/cheqd/studio/commit/2280891d52494866336a0bb38c6e01f566952827))
* changes for 3.21.3 ([#967](https://github.com/cheqd/studio/issues/967)) ([5b34581](https://github.com/cheqd/studio/commit/5b34581ecc17bd4731ee56ff04d72e90e64dc271))
* check the status of every credential in a presentation ([75e5a7c](https://github.com/cheqd/studio/commit/75e5a7c90ef7b0c85c8f98f6b1775249c83045b7))
* **credentials:** verify JSON-LD with each version of schema.org ([e62183e](https://github.com/cheqd/studio/commit/e62183e3757fda82e2d25f01adf6655599e019f5))
* **credo:** answer with Veramo's provider, type order and signer ([f93ffe7](https://github.com/cheqd/studio/commit/f93ffe77992c01cb55d07743767a63c6ebfd915e))
* **credo:** find the key of a JWT credential that names none ([df4357c](https://github.com/cheqd/studio/commit/df4357ccf2935dad6fec57f7de8506a42b4a1fd5))
* **credo:** follow a DID update that landed without being recorded ([e2ca350](https://github.com/cheqd/studio/commit/e2ca3505384132e626dc954323b3168822a30ac6))
* **credo:** limit the work of finding the keys of JWT credentials ([9f2e3d7](https://github.com/cheqd/studio/commit/9f2e3d70589755d5d62ebe6be67836adc15e3c86))
* **credo:** publish DIDComm services as they were sent ([2af6ce1](https://github.com/cheqd/studio/commit/2af6ce1d08946947a910a67ab14db8472b604655))
* **credo:** read status-list contexts from the bundled copies ([d51f8eb](https://github.com/cheqd/studio/commit/d51f8eb151f0f8e119b67ecd22c4baf6744a2807))
* **credo:** sign a new Bitstring list under the payer lock ([afaa2a7](https://github.com/cheqd/studio/commit/afaa2a7270191329d929da931af297f68bde7a43))
* **credo:** verify a presentation made without a challenge ([bc9ff3f](https://github.com/cheqd/studio/commit/bc9ff3fbf50c392d9098302a9670802c2e51f547))
* **credo:** verify JWTs from DIDs that have no assertionMethod ([1376b98](https://github.com/cheqd/studio/commit/1376b989d736e8ca9ac633aa16ae9df8a011a237))
* **did:** build each DID update on the current document ([e0eb71a](https://github.com/cheqd/studio/commit/e0eb71a48bdeab595f21ef6f26dfa1ce3b018aca))
* **locks:** keep agent status changes to a small share of the pool ([a4961e7](https://github.com/cheqd/studio/commit/a4961e7bfda32695c0d61d3f6de8766a130303c7))
* read issuer, holder, dates and status of JSON-LD by their keys ([6aeb5b1](https://github.com/cheqd/studio/commit/6aeb5b16a42685c785ba36eddaa60bf342bb22e8))
* send resolver content byte for byte, text included ([6503222](https://github.com/cheqd/studio/commit/6503222ca39acb9b462072e5649e6a4c2855f7f2))

## [3.21.2](https://github.com/cheqd/studio/compare/3.21.1...3.21.2) (2026-12-09)

### Bug Fixes

* match credential JSON with its signed JWT ([b8d2b0b](https://github.com/cheqd/studio/commit/b8d2b0b9ecc8345abe539afaec4c4bd479c2b568))
* verify credential JSON and presented credentials ([#965](https://github.com/cheqd/studio/issues/965)) ([e02b3f9](https://github.com/cheqd/studio/commit/e02b3f9c79eacff4271eeb8d6c4c6b10247edf8f))
* verify each credential in a presentation ([ad50cd4](https://github.com/cheqd/studio/commit/ad50cd46aa17696d018a17cd02eb74bef84df669))

## [3.21.1](https://github.com/cheqd/studio/compare/3.21.0...3.21.1) (2026-12-08)

### Bug Fixes

* **account:** keep one sign-in per account ([59a6c47](https://github.com/cheqd/studio/commit/59a6c47562875beeac8c5a83d806161d480c9a5b))
* **account:** keep one sign-in per account ([#960](https://github.com/cheqd/studio/issues/960)) ([baf4739](https://github.com/cheqd/studio/commit/baf47397407caac6a34033e4ac1fce49817c7d82))
* **agents:** keep new payment addresses in step with a suspension ([9d4e7a5](https://github.com/cheqd/studio/commit/9d4e7a5b3cbbf3ff1f89f90e24cc6f8d6246408f))
* **agents:** revoke every credential of a grant that is changing ([36a77e4](https://github.com/cheqd/studio/commit/36a77e484478f5eb62bde668bb5c65861e247631))
* allow the resolver's larger metadata answers ([84e82e8](https://github.com/cheqd/studio/commit/84e82e82f817ff0f768879c661328fdfaffb14d7))
* answer 400 for a status list position that is not next ([8d3ec99](https://github.com/cheqd/studio/commit/8d3ec99b7870219d2aa5ffa867990cb09ccf9508))
* answer 400 for a status list position that is not next ([#962](https://github.com/cheqd/studio/issues/962)) ([9588cca](https://github.com/cheqd/studio/commit/9588cca319c4f0388c34becc8477369e9d29393c))
* answer alike for a missing artefact and another account's ([6585558](https://github.com/cheqd/studio/commit/658555845347baf7fc6e00012fd04ea59fc67b7b))
* **api-keys:** limit an API key to reading and revoking itself ([41e893a](https://github.com/cheqd/studio/commit/41e893a2272c30ceb12a95e7c536a72c93a60fe9))
* **api:** keep accepting several purposes when creating a status list ([af01400](https://github.com/cheqd/studio/commit/af01400bdda65d5aaff0974c541397d56ef0d0a9))
* **api:** refuse repeated query parameters and check staff first ([7b4cebc](https://github.com/cheqd/studio/commit/7b4cebc738f41ee76b171078ea3e45bc9ece9122))
* **credentials:** keep earlier revocations on token status lists ([76919c4](https://github.com/cheqd/studio/commit/76919c49f5d79c9b0e356ede700a3fba9c08f899))
* **credo:** build every status list update on the last one written ([b87bd07](https://github.com/cheqd/studio/commit/b87bd07b0baad55d8aacf84a3bf8990c72f45427))
* **credo:** keep a new customer's first calls off the main pool ([afec968](https://github.com/cheqd/studio/commit/afec968e380ff605dc98a32792ea49d3b034d4e7))
* **credo:** keep status lists verifiable when a DID's keys change ([a80ce89](https://github.com/cheqd/studio/commit/a80ce896f34c1926f601feabd13adae1ad54b87f))
* **credo:** keep status lists verifiable when a DID's keys change ([#961](https://github.com/cheqd/studio/issues/961)) ([bec3638](https://github.com/cheqd/studio/commit/bec36384510a3e986584e7e5a2548a718ef18d83))
* **credo:** order status list versions by the ledger's time ([4f7242a](https://github.com/cheqd/studio/commit/4f7242acb51cc81f27df22dc6d686e775f2bc982))
* **credo:** sign status lists only with keys Credo has a link for ([1991674](https://github.com/cheqd/studio/commit/199167433a94ebe65afef8ac61c788a309c48c45))
* **credo:** sign status lists with a key Studio holds ([314efa0](https://github.com/cheqd/studio/commit/314efa05a4245f61082b5fe9252784d644e30b54))
* **deps:** patch high and critical advisories in production packages ([0c042f0](https://github.com/cheqd/studio/commit/0c042f014109a45f751805ab380ebf34fa4dfac6))
* keep plan roles in step with Stripe, and correct three error codes ([3702dae](https://github.com/cheqd/studio/commit/3702dae9bfba307fca3b17b0ea661ec0ecace9dd)), closes [#943](https://github.com/cheqd/studio/issues/943)
* **ledger:** give billing and store creation a share of the lock pool ([f53805e](https://github.com/cheqd/studio/commit/f53805e31d13565c9805311d443215e3e7aec844))
* **ledger:** keep the indexer running past values it cannot store ([e254c99](https://github.com/cheqd/studio/commit/e254c994996c5b9bc7b105c895602991983509a4))
* **ledger:** share the payer-lock connections between customers ([363c5b1](https://github.com/cheqd/studio/commit/363c5b13983db44961c066faa991a4a144cfb9e7))
* **limits:** make the per-IP limit hold for IPv6 and a full table ([aeed5ea](https://github.com/cheqd/studio/commit/aeed5eaebccb3b6c3fbce453dc502d5474e6c092))
* pass resolver content through unchanged and tolerate bad headers ([5b7ec95](https://github.com/cheqd/studio/commit/5b7ec9524530d0d2e75b99c05c3ce6d216026857))
* post-release hardening for 3.21.1 ([#958](https://github.com/cheqd/studio/issues/958)) ([4604d5e](https://github.com/cheqd/studio/commit/4604d5e772251264c7a527e0104067d631a442d5)), closes [#950](https://github.com/cheqd/studio/issues/950) [#951](https://github.com/cheqd/studio/issues/951) [#952](https://github.com/cheqd/studio/issues/952) [#953](https://github.com/cheqd/studio/issues/953) [#955](https://github.com/cheqd/studio/issues/955) [#956](https://github.com/cheqd/studio/issues/956) [#957](https://github.com/cheqd/studio/issues/957) [#951](https://github.com/cheqd/studio/issues/951) [#957](https://github.com/cheqd/studio/issues/957) [#951](https://github.com/cheqd/studio/issues/951) [#955](https://github.com/cheqd/studio/issues/955)
* **security:** guard outbound requests of the earlier engine ([e0d9e7d](https://github.com/cheqd/studio/commit/e0d9e7d7421df4b6c0d34e242ce0d6e09aa00983))
* serve content from the resolver as data ([58ea644](https://github.com/cheqd/studio/commit/58ea6447121081d555ee22fc741839b674d03e4b))
* **startup:** check the configuration before connecting to the database ([ea4d153](https://github.com/cheqd/studio/commit/ea4d1538574c64a58927562154c496347114078d))

## [3.21.0](https://github.com/cheqd/studio/compare/3.20.0...3.21.0) (2026-12-07)

### Features

* **account:** add an audit log entry for admin-triggered account deletion ([892e3b7](https://github.com/cheqd/studio/commit/892e3b72b6341698710ddab5424bc43a24ced602)), closes [#874](https://github.com/cheqd/studio/issues/874) [cheqd/studio#872](https://github.com/cheqd/studio/issues/872)
* **account:** add POST /account/export-keys for DID and payment-account private keys ([3fae1ab](https://github.com/cheqd/studio/commit/3fae1ab0a4cb3a783aca4ee51b4954fad36a75a3)), closes [cheqd/studio#872](https://github.com/cheqd/studio/issues/872)
* **account:** block a fresh free trial for an email with a prior deleted account ([d2c3a6c](https://github.com/cheqd/studio/commit/d2c3a6c1eefb93039ba92bb4506c470f1caa3207)), closes [cheqd/studio#872](https://github.com/cheqd/studio/issues/872)
* **account:** hard-delete pipeline for self-service and admin account deletion ([0b65196](https://github.com/cheqd/studio/commit/0b65196de40c5e8409bdf5f0da0b2f12e4db62c7)), closes [cheqd/studio#872](https://github.com/cheqd/studio/issues/872)
* **account:** include a summary error string on failed deletion responses ([cc54f44](https://github.com/cheqd/studio/commit/cc54f44d718b9ea6812642fe4c67134915dd1ed8)), closes [cheqd/studio#872](https://github.com/cheqd/studio/issues/872)
* **account:** self-service + admin account deletion, key export, trial-abuse prevention ([#873](https://github.com/cheqd/studio/issues/873)) ([ee327fd](https://github.com/cheqd/studio/commit/ee327fd06d2b5adfc4806849dbf9b4e3013f2967)), closes [#872](https://github.com/cheqd/studio/issues/872)
* add advisory lock helper for ledger writes per fee payer ([75d164a](https://github.com/cheqd/studio/commit/75d164a4a543b6b0e22cbf763f20dd479cdbc8d1))
* **admin:** audit every refused non-staff call to an admin route ([a051e38](https://github.com/cheqd/studio/commit/a051e388c833f4cbd14939e4619c57b691643db1))
* **admin:** let staff read the flags that apply to one customer ([97a8e9f](https://github.com/cheqd/studio/commit/97a8e9f19073cc1c7f2778a44d49105da05c67ee))
* **agent:** add agent routes, validation, auth rules and OpenAPI ([73f1fa8](https://github.com/cheqd/studio/commit/73f1fa8e1aa4b78271a2f9cc57af4d0968e5b8ed))
* **agent:** add agent service, card signing, authority and verification ([564a919](https://github.com/cheqd/studio/commit/564a919120a402d73b2af44758abdf66835a2cd3))
* **agents:** opt-in acts-for on cards; 409 for pre-Credo issuers ([ef45c76](https://github.com/cheqd/studio/commit/ef45c7674ca0e7af467bea4cfbd4804fe43ab482))
* Credo release integration of the open release PRs ([#922](https://github.com/cheqd/studio/issues/922)) ([410fd1b](https://github.com/cheqd/studio/commit/410fd1b95444d374e91fa0eaee652510e4353b2b)), closes [#908](https://github.com/cheqd/studio/issues/908) [#909](https://github.com/cheqd/studio/issues/909) [#910](https://github.com/cheqd/studio/issues/910) [#911](https://github.com/cheqd/studio/issues/911) [#912](https://github.com/cheqd/studio/issues/912) [#914](https://github.com/cheqd/studio/issues/914) [#915](https://github.com/cheqd/studio/issues/915) [#888](https://github.com/cheqd/studio/issues/888) [#889](https://github.com/cheqd/studio/issues/889) [#896](https://github.com/cheqd/studio/issues/896) [#890](https://github.com/cheqd/studio/issues/890) [#917](https://github.com/cheqd/studio/issues/917) [#918](https://github.com/cheqd/studio/issues/918) [#919](https://github.com/cheqd/studio/issues/919) [#920](https://github.com/cheqd/studio/issues/920) [#921](https://github.com/cheqd/studio/issues/921) [#917](https://github.com/cheqd/studio/issues/917) [#918](https://github.com/cheqd/studio/issues/918) [#919](https://github.com/cheqd/studio/issues/919) [#920](https://github.com/cheqd/studio/issues/920) [#910](https://github.com/cheqd/studio/issues/910) [#921](https://github.com/cheqd/studio/issues/921) [#910](https://github.com/cheqd/studio/issues/910) [#920](https://github.com/cheqd/studio/issues/920)
* **engine:** add optional agent capabilities to IdentityEngine ([4e12702](https://github.com/cheqd/studio/commit/4e12702b53d28d642b8c64a237a8092b6d4baa6e))
* **flags:** decide who sees the portal's credential screens ([cee4735](https://github.com/cheqd/studio/commit/cee4735ad82924dea83fae911cf4113e30b081de))
* implement CredoEngine core behind the engine router ([b8b3424](https://github.com/cheqd/studio/commit/b8b342404be2316bd4cb859d52b6041db3a7e596))
* let the Credo engine delete a customer's tenant ([152684e](https://github.com/cheqd/studio/commit/152684efa5ad28cc4d153257adf1de9ce3e61110))
* **operations:** record how each operation's caller authenticated ([66f3d9a](https://github.com/cheqd/studio/commit/66f3d9ad77944c91d934e9aed7c8380f6d33b8fd))
* route new artefacts to Credo, add agents, A2A, staff access policy and analytics (Phase 1) ([#894](https://github.com/cheqd/studio/issues/894)) ([e66baa7](https://github.com/cheqd/studio/commit/e66baa7416f51ba9ebbbc6afe0f24f99e1aa80ec))

### Bug Fixes

* 409 for revoking a revoked agent grant or payment binding, and return the rotation txHash ([#932](https://github.com/cheqd/studio/issues/932)) ([c34964e](https://github.com/cheqd/studio/commit/c34964ee414d651225cb5eceab0f3f6c491107e7))
* accept revocation and suspension on a Bitstring list at issuance ([3597544](https://github.com/cheqd/studio/commit/3597544ad3b42949c1cf16f65b24d74ac1f5bc34))
* **account:** don't call a method on the entity constructor's own argument ([f0ce30e](https://github.com/cheqd/studio/commit/f0ce30e80950b0ebd9acb6a63a0e25df1ba5db85))
* **account:** roll back the deletion record if the DB delete doesn't succeed ([145a907](https://github.com/cheqd/studio/commit/145a9070963719bc3a566c0d4e6c1f4b09cb8e57)), closes [cheqd/studio#872](https://github.com/cheqd/studio/issues/872)
* **admin:** report the engine for verify, list and read per customer ([69f10f3](https://github.com/cheqd/studio/commit/69f10f3e175079f59b1133abb74cb55ebb8bb793))
* **agents:** batch delete revocations and answer 202 when they run long ([1fbcc66](https://github.com/cheqd/studio/commit/1fbcc66a9f34426ca65534b4156fc15cda18bfa0))
* **agents:** key rotation signer set and fast agent delete ([#928](https://github.com/cheqd/studio/issues/928)) ([295724d](https://github.com/cheqd/studio/commit/295724d215d8c8b47793c4f6804beacbb1af20d7)), closes [#key-2](https://github.com/cheqd/studio/issues/key-2)
* **agents:** sign key rotations with the keys the cheqd SDK accepts ([cd24c10](https://github.com/cheqd/studio/commit/cd24c104ddd9747f307395e638018447b378d160))
* **analytics:** say when the ledger index has not caught up ([f8d1011](https://github.com/cheqd/studio/commit/f8d1011ef16e4cb580f9ef3974f906483bbbe357))
* ask the resolver for metadata in the already-deactivated check ([f01e068](https://github.com/cheqd/studio/commit/f01e068d6c95293e036f856edeeaffc14e0f8ecf))
* **auth:** bind M2M clients to audience and allowed customers ([63208f1](https://github.com/cheqd/studio/commit/63208f1db02e91968adeb823a0b50a47f284da0b))
* **auth:** check the portal bearer's audience and client (A-079) ([9c5fab0](https://github.com/cheqd/studio/commit/9c5fab055248a795752595ca4e10c31c2f1cb952))
* **auth:** check the portal bearer's audience and client (A-079) ([#940](https://github.com/cheqd/studio/issues/940)) ([5e7ad07](https://github.com/cheqd/studio/commit/5e7ad07f098369cf27b7ae81808145e02e4ef1b4))
* **auth:** pass the bearer token, not customer-id, to the M2M JWT verifier ([#875](https://github.com/cheqd/studio/issues/875)) ([11cd7aa](https://github.com/cheqd/studio/commit/11cd7aa14fd2e81ffa848e48cd85f603f6ee5bbc)), closes [#873](https://github.com/cheqd/studio/issues/873) [#874](https://github.com/cheqd/studio/issues/874)
* **auth:** pass the bearer token, not the customer-id header, to the M2M JWT verifier ([942070b](https://github.com/cheqd/studio/commit/942070bd72ae9b8a2ced1b2b2ff2ca4df3cf6a1a)), closes [#873](https://github.com/cheqd/studio/issues/873) [cheqd/studio#874](https://github.com/cheqd/studio/issues/874)
* **auth:** say which plan a refused write needs ([ec00edc](https://github.com/cheqd/studio/commit/ec00edc7d7320e9d4a805229351cc9cfa2d05d36))
* billing, plan refusals, agents, ecosystem list and DID fixes from the 29 Nov run ([#929](https://github.com/cheqd/studio/issues/929)) ([67262af](https://github.com/cheqd/studio/commit/67262af0ea2a361d7ee001e79c5ee530dda5e286))
* **billing:** link Stripe customers matched by email; 409 without one ([e7fa9a7](https://github.com/cheqd/studio/commit/e7fa9a79f3de6dbe9cc62fd002b39c5cebdb0a1c))
* bundle status-list contexts for Veramo JSON-LD credentials ([b243b46](https://github.com/cheqd/studio/commit/b243b46a934b7e90ce31da8ac04ae87f745e9b64))
* check presentation challenge and domain on Credo only when supplied ([422198d](https://github.com/cheqd/studio/commit/422198d239c1a5688c3e12389fe816e2733bd6b0))
* check presentation status only for credentials that carry one ([82204f7](https://github.com/cheqd/studio/commit/82204f752ec765aae28a849e68260354685d4249))
* close the merged integration test block and format it ([6fee42b](https://github.com/cheqd/studio/commit/6fee42b5292124b05e971097c9844c4bcbde69a3))
* credential issue, verify and presentation fixes from the 29 Nov staging run ([#930](https://github.com/cheqd/studio/issues/930)) ([45a9296](https://github.com/cheqd/studio/commit/45a929607666157925cb89ecc75a88c07cfd9ee4))
* **credential:** default issue format to JWT and put VC context first ([be1f85a](https://github.com/cheqd/studio/commit/be1f85a7c0d5f3f59efc9dd4e7f4c110ba4cc952))
* **credentials:** accept a pending offer when its credential is imported ([1cbf293](https://github.com/cheqd/studio/commit/1cbf29354a74327e7a99ad11ddd2296160215d0b))
* **credentials:** give back the status list index of a failed issue ([9f193a5](https://github.com/cheqd/studio/commit/9f193a53d7786f4626ce150c2f22b0e063bcf90f))
* **credentials:** import, JSON-LD issue and status list slot fixes ([#926](https://github.com/cheqd/studio/issues/926)) ([0fe47a6](https://github.com/cheqd/studio/commit/0fe47a693d7ed83836758a821badbb8d8285baa1))
* **credentials:** return the full body of JSON-LD credentials ([392bc98](https://github.com/cheqd/studio/commit/392bc98551f1a26a077d2b606335c1e8ff9c004d))
* **credentials:** usable Bitstring lists and clear context errors ([f8455c4](https://github.com/cheqd/studio/commit/f8455c470a96a7ff89f286a4e7abcf07d0adfd21)), closes [#945](https://github.com/cheqd/studio/issues/945) [#944](https://github.com/cheqd/studio/issues/944)
* **credentials:** usable Bitstring lists and clear context errors ([#949](https://github.com/cheqd/studio/issues/949)) ([4036b3a](https://github.com/cheqd/studio/commit/4036b3a75c0d9c5cc8f1c3c6948080b7d418b192)), closes [#944](https://github.com/cheqd/studio/issues/944) [#945](https://github.com/cheqd/studio/issues/945) [#944](https://github.com/cheqd/studio/issues/944) [#945](https://github.com/cheqd/studio/issues/945)
* **credo:** answer 400 for JSON-LD attributes no context defines ([e4c4825](https://github.com/cheqd/studio/commit/e4c48250ce1bf94e3f2c50a9add666ca126e8fbf))
* **credo:** make Bitstring lists pass Veramo's status-list proof check ([ccdae96](https://github.com/cheqd/studio/commit/ccdae96c5a9942918766e9456cf6215a62929e6b))
* **credo:** report revoked and suspended when verifying with status ([cd29a7c](https://github.com/cheqd/studio/commit/cd29a7c3bba7890f1fee1a9728ad5585e252539c))
* **credo:** report revoked and suspended when verifying with status ([#925](https://github.com/cheqd/studio/issues/925)) ([aef1e8e](https://github.com/cheqd/studio/commit/aef1e8ed15a17772d91a5f2dbde289614c57fe30))
* **credo:** verify the status of StatusList2021 credentials issued on Veramo ([9b0063d](https://github.com/cheqd/studio/commit/9b0063d02ce979ca617181f3b56b6187ad58c865))
* **credo:** verify the status of StatusList2021 credentials issued on Veramo ([#924](https://github.com/cheqd/studio/issues/924)) ([0791f5f](https://github.com/cheqd/studio/commit/0791f5fdd58d9618161313fc6d6b5ea94cdfc91f))
* delete accounts whose DIDs hold others' credentials ([1729e62](https://github.com/cheqd/studio/commit/1729e62c3193e8640ff20d038ec7a154cc807311))
* delete accounts with data, their keys and Credo tenant ([#935](https://github.com/cheqd/studio/issues/935)) ([08dbd76](https://github.com/cheqd/studio/commit/08dbd7675d89a3b0ce299f18a41ffa4fbb5bf340))
* delete the Credo tenant with the account ([21c3089](https://github.com/cheqd/studio/commit/21c3089709f4ade4806d98e9422525e533d9f298))
* **deps:** override packages with critical advisories ([6e8b0e4](https://github.com/cheqd/studio/commit/6e8b0e49ad02f1ef9a955189d659863c0dba36a9))
* **deps:** override packages with critical advisories ([#942](https://github.com/cheqd/studio/issues/942)) ([b259808](https://github.com/cheqd/studio/commit/b2598087edda39b86b58352c8772108a2774cb52))
* **did:** 409 when deactivating an already deactivated DID ([356190a](https://github.com/cheqd/studio/commit/356190a1eecb30c37de6eaf0c8bbaac134a4078d))
* **docker:** install wget in the Debian runtime image ([32a9e0b](https://github.com/cheqd/studio/commit/32a9e0bae1a5b9e7b19e10604533dd62af57eca0))
* encrypt key exports with a password and require fresh sign-in (A-058) ([#895](https://github.com/cheqd/studio/issues/895)) ([62f621c](https://github.com/cheqd/studio/commit/62f621c485f56b94be1b45ef806acc5a743a0bc2))
* enforce issuer ownership on credential revoke, suspend and reinstate ([#885](https://github.com/cheqd/studio/issues/885)) ([243b1f3](https://github.com/cheqd/studio/commit/243b1f3608a4fcd6d24e60af520dce9907ff3de0))
* **identity:** support DIDs that list a key Studio does not hold ([c8de487](https://github.com/cheqd/studio/commit/c8de4879d62c0ddbb0cfc0fad7c6896121f5ff51))
* **identity:** support DIDs that list a key Studio does not hold ([#948](https://github.com/cheqd/studio/issues/948)) ([bcc768e](https://github.com/cheqd/studio/commit/bcc768ee3067e3e4c1783b09773082daa4650ff6))
* keep issued status when a Bitstring entry reads valid ([ae5aca8](https://github.com/cheqd/studio/commit/ae5aca8efe43f9178f1636312bb45fb90b6bfd47))
* make the contract recorder dry run send read-only steps only ([aca5184](https://github.com/cheqd/studio/commit/aca5184fe8fc98df36ece453e804f3d2687729e8))
* offer the free trial once per customer ([12816a8](https://github.com/cheqd/studio/commit/12816a83d1ef207576ba3c429ae7728f54898d0a))
* offer the free trial once per customer ([#937](https://github.com/cheqd/studio/issues/937)) ([5ee2206](https://github.com/cheqd/studio/commit/5ee2206cf5927fbddefc3b8dd38af660ee84adf8))
* presentation challenge and trust-registry error codes ([#913](https://github.com/cheqd/studio/issues/913)) ([1d312b7](https://github.com/cheqd/studio/commit/1d312b7c1d5675caa52f5df396a687557a508ed6)), closes [#905](https://github.com/cheqd/studio/issues/905) [#904](https://github.com/cheqd/studio/issues/904)
* refuse accreditations naming a deactivated DID by resolving with metadata ([535f415](https://github.com/cheqd/studio/commit/535f415af903762435cf298c8e7449203ceac7a3))
* refuse faucet requests whose body is not JSON ([117ef9c](https://github.com/cheqd/studio/commit/117ef9c3c6293efccd979ad5a2bd0c0cc8d59b7e))
* refuse issuing with a status entry that names no list type ([6ee2cf8](https://github.com/cheqd/studio/commit/6ee2cf8e77bc32bebafd044057376133572c23ee))
* refuse resources under a deactivated DID by resolving with metadata ([59da2e8](https://github.com/cheqd/studio/commit/59da2e84eb5030a9b6fcd990c84760a068d76d8b))
* refuse revoking a payment address binding that is already revoked ([9029cef](https://github.com/cheqd/studio/commit/9029cef0b64b00b0a4ef09b1e1736ebe4da6bcb9))
* refuse revoking an agent grant that is already revoked ([95da987](https://github.com/cheqd/studio/commit/95da9878c50174cd26174d6cc355d1afe9da4dd1))
* refuse updating a deactivated DID by resolving with metadata ([53af650](https://github.com/cheqd/studio/commit/53af65092ce68d0f11d9fc3b8fbf25287e8d7fd7))
* resolve with metadata wherever a deactivated DID is refused ([#934](https://github.com/cheqd/studio/issues/934)) ([448547f](https://github.com/cheqd/studio/commit/448547fa0c60776123328063ad48e307d9b69c0f))
* return the credential of a Credo JWT on issued credential reads ([04c6331](https://github.com/cheqd/studio/commit/04c63313656162a64c8053f8ab018c71d9939450))
* return the ledger transaction hash of an agent key rotation ([873cca3](https://github.com/cheqd/studio/commit/873cca334456daa8ff9fbb675034fbd5b8e9f386))
* route new status lists by DID engine and fix issue defaults ([#907](https://github.com/cheqd/studio/issues/907)) ([d6d2797](https://github.com/cheqd/studio/commit/d6d2797f0510278a007031af8b4de4065cc8cee0))
* **security:** exact CORS match, constant-time hook check, safer cookie ([2459bf1](https://github.com/cheqd/studio/commit/2459bf1b62cc6335571b39a31a2561ab4fde0987))
* **security:** exact CORS match, constant-time webhook check, safer session cookie ([#941](https://github.com/cheqd/studio/issues/941)) ([c59fcd0](https://github.com/cheqd/studio/commit/c59fcd0994171af0aef96151bcd838d08c63cda7))
* see a deactivated credential issuer by resolving with metadata ([0affbe9](https://github.com/cheqd/studio/commit/0affbe92905fa707cb0d5f8de172e414572ca6aa))
* **server:** log the DB connect failure to stderr, not stdout ([0c906d1](https://github.com/cheqd/studio/commit/0c906d1745fb2da33ee9b50f774b2f6c550be0eb))
* **server:** wait for the DB connection before accepting requests ([118e714](https://github.com/cheqd/studio/commit/118e7149e6b205856754e0638d62e4a8be8e15d8))
* staff deletes run the same steps as self-service deletes ([e55c832](https://github.com/cheqd/studio/commit/e55c8325c59394bbddcee01aa7f6522e3badb098))
* staff deletes run the same steps as self-service deletes ([#936](https://github.com/cheqd/studio/issues/936)) ([3613933](https://github.com/cheqd/studio/commit/36139333ed2e543ebc224b1c1780a5a818061f89)), closes [#935](https://github.com/cheqd/studio/issues/935) [#935](https://github.com/cheqd/studio/issues/935)
* **status-list:** create new lists on the engine that holds their DID ([0a70ce8](https://github.com/cheqd/studio/commit/0a70ce8fc24e2dc19eced12eee05d3116c0dc5cc))
* stop the accreditation list cross-joining the resource table ([cd7bda4](https://github.com/cheqd/studio/commit/cd7bda411f3ef89f3d103ce21a1b788237bf5ee3))
* stop the accreditation list cross-joining the resource table ([#931](https://github.com/cheqd/studio/issues/931)) ([280c46f](https://github.com/cheqd/studio/commit/280c46fd02a4a707cce174db6317f34a04c41934)), closes [#772](https://github.com/cheqd/studio/issues/772)
* trust-registry list cache, ledger analytics delay state and admin denial audit ([#927](https://github.com/cheqd/studio/issues/927)) ([e3eaf93](https://github.com/cheqd/studio/commit/e3eaf9349dc0b451c339fbab666d927dffbcc7ed))
* **trust-registry:** cache accreditation content and stop a full cache ([1324508](https://github.com/cheqd/studio/commit/132450842324ebe65997f2120b09e42348512988))
* **trust-registry:** page the accreditation list, time-limit resolves ([aa16876](https://github.com/cheqd/studio/commit/aa1687655bfa87e85855626ff0b587a8ccecf9a1))
* verify credentials from Credo issuers on Credo ([83bb1ae](https://github.com/cheqd/studio/commit/83bb1ae55398b88906d8e296e89483cf87fe2f99))
* verify presentations from Credo issuers on Credo ([4893fb8](https://github.com/cheqd/studio/commit/4893fb8a90794e3e66c761aa9bdba06714f19976))
* verify presentations from Credo issuers on Credo ([#933](https://github.com/cheqd/studio/issues/933)) ([f4231cd](https://github.com/cheqd/studio/commit/f4231cd9e67455b71cc9b5d918ea24ca9c2a16a8)), closes [#930](https://github.com/cheqd/studio/issues/930) [#930](https://github.com/cheqd/studio/issues/930) [#930](https://github.com/cheqd/studio/issues/930)

## [3.21.0-develop.21](https://github.com/cheqd/studio/compare/3.21.0-develop.20...3.21.0-develop.21) (2026-12-07)

### Bug Fixes

* **credentials:** usable Bitstring lists and clear context errors ([f8455c4](https://github.com/cheqd/studio/commit/f8455c470a96a7ff89f286a4e7abcf07d0adfd21)), closes [#945](https://github.com/cheqd/studio/issues/945) [#944](https://github.com/cheqd/studio/issues/944)
* **credentials:** usable Bitstring lists and clear context errors ([#949](https://github.com/cheqd/studio/issues/949)) ([4036b3a](https://github.com/cheqd/studio/commit/4036b3a75c0d9c5cc8f1c3c6948080b7d418b192)), closes [#944](https://github.com/cheqd/studio/issues/944) [#945](https://github.com/cheqd/studio/issues/945) [#944](https://github.com/cheqd/studio/issues/944) [#945](https://github.com/cheqd/studio/issues/945)

## [3.21.0-develop.20](https://github.com/cheqd/studio/compare/3.21.0-develop.19...3.21.0-develop.20) (2026-12-07)

### Bug Fixes

* **identity:** support DIDs that list a key Studio does not hold ([c8de487](https://github.com/cheqd/studio/commit/c8de4879d62c0ddbb0cfc0fad7c6896121f5ff51))
* **identity:** support DIDs that list a key Studio does not hold ([#948](https://github.com/cheqd/studio/issues/948)) ([bcc768e](https://github.com/cheqd/studio/commit/bcc768ee3067e3e4c1783b09773082daa4650ff6))

## [3.21.0-develop.19](https://github.com/cheqd/studio/compare/3.21.0-develop.18...3.21.0-develop.19) (2026-12-02)

### Bug Fixes

* **auth:** check the portal bearer's audience and client (A-079) ([9c5fab0](https://github.com/cheqd/studio/commit/9c5fab055248a795752595ca4e10c31c2f1cb952))
* **auth:** check the portal bearer's audience and client (A-079) ([#940](https://github.com/cheqd/studio/issues/940)) ([5e7ad07](https://github.com/cheqd/studio/commit/5e7ad07f098369cf27b7ae81808145e02e4ef1b4))
* **deps:** override packages with critical advisories ([6e8b0e4](https://github.com/cheqd/studio/commit/6e8b0e49ad02f1ef9a955189d659863c0dba36a9))
* **deps:** override packages with critical advisories ([#942](https://github.com/cheqd/studio/issues/942)) ([b259808](https://github.com/cheqd/studio/commit/b2598087edda39b86b58352c8772108a2774cb52))
* **security:** exact CORS match, constant-time hook check, safer cookie ([2459bf1](https://github.com/cheqd/studio/commit/2459bf1b62cc6335571b39a31a2561ab4fde0987))
* **security:** exact CORS match, constant-time webhook check, safer session cookie ([#941](https://github.com/cheqd/studio/issues/941)) ([c59fcd0](https://github.com/cheqd/studio/commit/c59fcd0994171af0aef96151bcd838d08c63cda7))

## [3.21.0-develop.18](https://github.com/cheqd/studio/compare/3.21.0-develop.17...3.21.0-develop.18) (2026-12-01)

### Bug Fixes

* offer the free trial once per customer ([12816a8](https://github.com/cheqd/studio/commit/12816a83d1ef207576ba3c429ae7728f54898d0a))
* offer the free trial once per customer ([#937](https://github.com/cheqd/studio/issues/937)) ([5ee2206](https://github.com/cheqd/studio/commit/5ee2206cf5927fbddefc3b8dd38af660ee84adf8))

## [3.21.0-develop.17](https://github.com/cheqd/studio/compare/3.21.0-develop.16...3.21.0-develop.17) (2026-12-01)

### Bug Fixes

* staff deletes run the same steps as self-service deletes ([e55c832](https://github.com/cheqd/studio/commit/e55c8325c59394bbddcee01aa7f6522e3badb098))
* staff deletes run the same steps as self-service deletes ([#936](https://github.com/cheqd/studio/issues/936)) ([3613933](https://github.com/cheqd/studio/commit/36139333ed2e543ebc224b1c1780a5a818061f89)), closes [#935](https://github.com/cheqd/studio/issues/935) [#935](https://github.com/cheqd/studio/issues/935)

## [3.21.0-develop.16](https://github.com/cheqd/studio/compare/3.21.0-develop.15...3.21.0-develop.16) (2026-12-01)

### Features

* let the Credo engine delete a customer's tenant ([152684e](https://github.com/cheqd/studio/commit/152684efa5ad28cc4d153257adf1de9ce3e61110))

### Bug Fixes

* delete accounts whose DIDs hold others' credentials ([1729e62](https://github.com/cheqd/studio/commit/1729e62c3193e8640ff20d038ec7a154cc807311))
* delete accounts with data, their keys and Credo tenant ([#935](https://github.com/cheqd/studio/issues/935)) ([08dbd76](https://github.com/cheqd/studio/commit/08dbd7675d89a3b0ce299f18a41ffa4fbb5bf340))
* delete the Credo tenant with the account ([21c3089](https://github.com/cheqd/studio/commit/21c3089709f4ade4806d98e9422525e533d9f298))

## [3.21.0-develop.15](https://github.com/cheqd/studio/compare/3.21.0-develop.14...3.21.0-develop.15) (2026-12-01)

### Bug Fixes

* ask the resolver for metadata in the already-deactivated check ([f01e068](https://github.com/cheqd/studio/commit/f01e068d6c95293e036f856edeeaffc14e0f8ecf))
* check presentation challenge and domain on Credo only when supplied ([422198d](https://github.com/cheqd/studio/commit/422198d239c1a5688c3e12389fe816e2733bd6b0))
* refuse accreditations naming a deactivated DID by resolving with metadata ([535f415](https://github.com/cheqd/studio/commit/535f415af903762435cf298c8e7449203ceac7a3))
* refuse resources under a deactivated DID by resolving with metadata ([59da2e8](https://github.com/cheqd/studio/commit/59da2e84eb5030a9b6fcd990c84760a068d76d8b))
* refuse updating a deactivated DID by resolving with metadata ([53af650](https://github.com/cheqd/studio/commit/53af65092ce68d0f11d9fc3b8fbf25287e8d7fd7))
* resolve with metadata wherever a deactivated DID is refused ([#934](https://github.com/cheqd/studio/issues/934)) ([448547f](https://github.com/cheqd/studio/commit/448547fa0c60776123328063ad48e307d9b69c0f))
* see a deactivated credential issuer by resolving with metadata ([0affbe9](https://github.com/cheqd/studio/commit/0affbe92905fa707cb0d5f8de172e414572ca6aa))
* verify presentations from Credo issuers on Credo ([4893fb8](https://github.com/cheqd/studio/commit/4893fb8a90794e3e66c761aa9bdba06714f19976))
* verify presentations from Credo issuers on Credo ([#933](https://github.com/cheqd/studio/issues/933)) ([f4231cd](https://github.com/cheqd/studio/commit/f4231cd9e67455b71cc9b5d918ea24ca9c2a16a8)), closes [#930](https://github.com/cheqd/studio/issues/930) [#930](https://github.com/cheqd/studio/issues/930) [#930](https://github.com/cheqd/studio/issues/930)

## [3.21.0-develop.14](https://github.com/cheqd/studio/compare/3.21.0-develop.13...3.21.0-develop.14) (2026-12-01)

### Bug Fixes

* 409 for revoking a revoked agent grant or payment binding, and return the rotation txHash ([#932](https://github.com/cheqd/studio/issues/932)) ([c34964e](https://github.com/cheqd/studio/commit/c34964ee414d651225cb5eceab0f3f6c491107e7))
* refuse revoking a payment address binding that is already revoked ([9029cef](https://github.com/cheqd/studio/commit/9029cef0b64b00b0a4ef09b1e1736ebe4da6bcb9))
* refuse revoking an agent grant that is already revoked ([95da987](https://github.com/cheqd/studio/commit/95da9878c50174cd26174d6cc355d1afe9da4dd1))
* return the ledger transaction hash of an agent key rotation ([873cca3](https://github.com/cheqd/studio/commit/873cca334456daa8ff9fbb675034fbd5b8e9f386))

## [3.21.0-develop.13](https://github.com/cheqd/studio/compare/3.21.0-develop.12...3.21.0-develop.13) (2026-12-01)

### Bug Fixes

* stop the accreditation list cross-joining the resource table ([cd7bda4](https://github.com/cheqd/studio/commit/cd7bda411f3ef89f3d103ce21a1b788237bf5ee3))
* stop the accreditation list cross-joining the resource table ([#931](https://github.com/cheqd/studio/issues/931)) ([280c46f](https://github.com/cheqd/studio/commit/280c46fd02a4a707cce174db6317f34a04c41934)), closes [#772](https://github.com/cheqd/studio/issues/772)

## [3.21.0-develop.12](https://github.com/cheqd/studio/compare/3.21.0-develop.11...3.21.0-develop.12) (2026-11-30)

### Features

* **agents:** opt-in acts-for on cards; 409 for pre-Credo issuers ([ef45c76](https://github.com/cheqd/studio/commit/ef45c7674ca0e7af467bea4cfbd4804fe43ab482))

### Bug Fixes

* accept revocation and suspension on a Bitstring list at issuance ([3597544](https://github.com/cheqd/studio/commit/3597544ad3b42949c1cf16f65b24d74ac1f5bc34))
* **admin:** report the engine for verify, list and read per customer ([69f10f3](https://github.com/cheqd/studio/commit/69f10f3e175079f59b1133abb74cb55ebb8bb793))
* **auth:** say which plan a refused write needs ([ec00edc](https://github.com/cheqd/studio/commit/ec00edc7d7320e9d4a805229351cc9cfa2d05d36))
* billing, plan refusals, agents, ecosystem list and DID fixes from the 29 Nov run ([#929](https://github.com/cheqd/studio/issues/929)) ([67262af](https://github.com/cheqd/studio/commit/67262af0ea2a361d7ee001e79c5ee530dda5e286))
* **billing:** link Stripe customers matched by email; 409 without one ([e7fa9a7](https://github.com/cheqd/studio/commit/e7fa9a79f3de6dbe9cc62fd002b39c5cebdb0a1c))
* bundle status-list contexts for Veramo JSON-LD credentials ([b243b46](https://github.com/cheqd/studio/commit/b243b46a934b7e90ce31da8ac04ae87f745e9b64))
* check presentation status only for credentials that carry one ([82204f7](https://github.com/cheqd/studio/commit/82204f752ec765aae28a849e68260354685d4249))
* credential issue, verify and presentation fixes from the 29 Nov staging run ([#930](https://github.com/cheqd/studio/issues/930)) ([45a9296](https://github.com/cheqd/studio/commit/45a929607666157925cb89ecc75a88c07cfd9ee4))
* **did:** 409 when deactivating an already deactivated DID ([356190a](https://github.com/cheqd/studio/commit/356190a1eecb30c37de6eaf0c8bbaac134a4078d))
* keep issued status when a Bitstring entry reads valid ([ae5aca8](https://github.com/cheqd/studio/commit/ae5aca8efe43f9178f1636312bb45fb90b6bfd47))
* refuse faucet requests whose body is not JSON ([117ef9c](https://github.com/cheqd/studio/commit/117ef9c3c6293efccd979ad5a2bd0c0cc8d59b7e))
* refuse issuing with a status entry that names no list type ([6ee2cf8](https://github.com/cheqd/studio/commit/6ee2cf8e77bc32bebafd044057376133572c23ee))
* return the credential of a Credo JWT on issued credential reads ([04c6331](https://github.com/cheqd/studio/commit/04c63313656162a64c8053f8ab018c71d9939450))
* **trust-registry:** page the accreditation list, time-limit resolves ([aa16876](https://github.com/cheqd/studio/commit/aa1687655bfa87e85855626ff0b587a8ccecf9a1))
* verify credentials from Credo issuers on Credo ([83bb1ae](https://github.com/cheqd/studio/commit/83bb1ae55398b88906d8e296e89483cf87fe2f99))

## [3.21.0-develop.11](https://github.com/cheqd/studio/compare/3.21.0-develop.10...3.21.0-develop.11) (2026-11-26)

### Features

* **admin:** audit every refused non-staff call to an admin route ([a051e38](https://github.com/cheqd/studio/commit/a051e388c833f4cbd14939e4619c57b691643db1))

### Bug Fixes

* **agents:** batch delete revocations and answer 202 when they run long ([1fbcc66](https://github.com/cheqd/studio/commit/1fbcc66a9f34426ca65534b4156fc15cda18bfa0))
* **agents:** key rotation signer set and fast agent delete ([#928](https://github.com/cheqd/studio/issues/928)) ([295724d](https://github.com/cheqd/studio/commit/295724d215d8c8b47793c4f6804beacbb1af20d7)), closes [#key-2](https://github.com/cheqd/studio/issues/key-2)
* **agents:** sign key rotations with the keys the cheqd SDK accepts ([cd24c10](https://github.com/cheqd/studio/commit/cd24c104ddd9747f307395e638018447b378d160))
* **analytics:** say when the ledger index has not caught up ([f8d1011](https://github.com/cheqd/studio/commit/f8d1011ef16e4cb580f9ef3974f906483bbbe357))
* trust-registry list cache, ledger analytics delay state and admin denial audit ([#927](https://github.com/cheqd/studio/issues/927)) ([e3eaf93](https://github.com/cheqd/studio/commit/e3eaf9349dc0b451c339fbab666d927dffbcc7ed))
* **trust-registry:** cache accreditation content and stop a full cache ([1324508](https://github.com/cheqd/studio/commit/132450842324ebe65997f2120b09e42348512988))

## [3.21.0-develop.10](https://github.com/cheqd/studio/compare/3.21.0-develop.9...3.21.0-develop.10) (2026-11-26)

### Bug Fixes

* **credentials:** accept a pending offer when its credential is imported ([1cbf293](https://github.com/cheqd/studio/commit/1cbf29354a74327e7a99ad11ddd2296160215d0b))
* **credentials:** give back the status list index of a failed issue ([9f193a5](https://github.com/cheqd/studio/commit/9f193a53d7786f4626ce150c2f22b0e063bcf90f))
* **credentials:** import, JSON-LD issue and status list slot fixes ([#926](https://github.com/cheqd/studio/issues/926)) ([0fe47a6](https://github.com/cheqd/studio/commit/0fe47a693d7ed83836758a821badbb8d8285baa1))
* **credentials:** return the full body of JSON-LD credentials ([392bc98](https://github.com/cheqd/studio/commit/392bc98551f1a26a077d2b606335c1e8ff9c004d))
* **credo:** answer 400 for JSON-LD attributes no context defines ([e4c4825](https://github.com/cheqd/studio/commit/e4c48250ce1bf94e3f2c50a9add666ca126e8fbf))

## [3.21.0-develop.9](https://github.com/cheqd/studio/compare/3.21.0-develop.8...3.21.0-develop.9) (2026-11-25)

### Bug Fixes

* **credo:** report revoked and suspended when verifying with status ([cd29a7c](https://github.com/cheqd/studio/commit/cd29a7c3bba7890f1fee1a9728ad5585e252539c))
* **credo:** report revoked and suspended when verifying with status ([#925](https://github.com/cheqd/studio/issues/925)) ([aef1e8e](https://github.com/cheqd/studio/commit/aef1e8ed15a17772d91a5f2dbde289614c57fe30))

## [3.21.0-develop.8](https://github.com/cheqd/studio/compare/3.21.0-develop.7...3.21.0-develop.8) (2026-11-25)

### Bug Fixes

* **credo:** verify the status of StatusList2021 credentials issued on Veramo ([9b0063d](https://github.com/cheqd/studio/commit/9b0063d02ce979ca617181f3b56b6187ad58c865))
* **credo:** verify the status of StatusList2021 credentials issued on Veramo ([#924](https://github.com/cheqd/studio/issues/924)) ([0791f5f](https://github.com/cheqd/studio/commit/0791f5fdd58d9618161313fc6d6b5ea94cdfc91f))

## [3.21.0-develop.7](https://github.com/cheqd/studio/compare/3.21.0-develop.6...3.21.0-develop.7) (2026-11-24)

### Features

* **admin:** let staff read the flags that apply to one customer ([97a8e9f](https://github.com/cheqd/studio/commit/97a8e9f19073cc1c7f2778a44d49105da05c67ee))
* Credo release integration of the open release PRs ([#922](https://github.com/cheqd/studio/issues/922)) ([410fd1b](https://github.com/cheqd/studio/commit/410fd1b95444d374e91fa0eaee652510e4353b2b)), closes [#908](https://github.com/cheqd/studio/issues/908) [#909](https://github.com/cheqd/studio/issues/909) [#910](https://github.com/cheqd/studio/issues/910) [#911](https://github.com/cheqd/studio/issues/911) [#912](https://github.com/cheqd/studio/issues/912) [#914](https://github.com/cheqd/studio/issues/914) [#915](https://github.com/cheqd/studio/issues/915) [#888](https://github.com/cheqd/studio/issues/888) [#889](https://github.com/cheqd/studio/issues/889) [#896](https://github.com/cheqd/studio/issues/896) [#890](https://github.com/cheqd/studio/issues/890) [#917](https://github.com/cheqd/studio/issues/917) [#918](https://github.com/cheqd/studio/issues/918) [#919](https://github.com/cheqd/studio/issues/919) [#920](https://github.com/cheqd/studio/issues/920) [#921](https://github.com/cheqd/studio/issues/921) [#917](https://github.com/cheqd/studio/issues/917) [#918](https://github.com/cheqd/studio/issues/918) [#919](https://github.com/cheqd/studio/issues/919) [#920](https://github.com/cheqd/studio/issues/920) [#910](https://github.com/cheqd/studio/issues/910) [#921](https://github.com/cheqd/studio/issues/921) [#910](https://github.com/cheqd/studio/issues/910) [#920](https://github.com/cheqd/studio/issues/920)
* **flags:** decide who sees the portal's credential screens ([cee4735](https://github.com/cheqd/studio/commit/cee4735ad82924dea83fae911cf4113e30b081de))
* **operations:** record how each operation's caller authenticated ([66f3d9a](https://github.com/cheqd/studio/commit/66f3d9ad77944c91d934e9aed7c8380f6d33b8fd))

### Bug Fixes

* **auth:** bind M2M clients to audience and allowed customers ([63208f1](https://github.com/cheqd/studio/commit/63208f1db02e91968adeb823a0b50a47f284da0b))
* **credential:** default issue format to JWT and put VC context first ([be1f85a](https://github.com/cheqd/studio/commit/be1f85a7c0d5f3f59efc9dd4e7f4c110ba4cc952))
* **credo:** make Bitstring lists pass Veramo's status-list proof check ([ccdae96](https://github.com/cheqd/studio/commit/ccdae96c5a9942918766e9456cf6215a62929e6b))
* presentation challenge and trust-registry error codes ([#913](https://github.com/cheqd/studio/issues/913)) ([1d312b7](https://github.com/cheqd/studio/commit/1d312b7c1d5675caa52f5df396a687557a508ed6)), closes [#905](https://github.com/cheqd/studio/issues/905) [#904](https://github.com/cheqd/studio/issues/904)
* route new status lists by DID engine and fix issue defaults ([#907](https://github.com/cheqd/studio/issues/907)) ([d6d2797](https://github.com/cheqd/studio/commit/d6d2797f0510278a007031af8b4de4065cc8cee0))
* **status-list:** create new lists on the engine that holds their DID ([0a70ce8](https://github.com/cheqd/studio/commit/0a70ce8fc24e2dc19eced12eee05d3116c0dc5cc))

## [3.21.0-develop.6](https://github.com/cheqd/studio/compare/3.21.0-develop.5...3.21.0-develop.6) (2026-11-16)

### Bug Fixes

* encrypt key exports with a password and require fresh sign-in (A-058) ([#895](https://github.com/cheqd/studio/issues/895)) ([62f621c](https://github.com/cheqd/studio/commit/62f621c485f56b94be1b45ef806acc5a743a0bc2))

## [3.21.0-develop.5](https://github.com/cheqd/studio/compare/3.21.0-develop.4...3.21.0-develop.5) (2026-11-16)

### Features

* add advisory lock helper for ledger writes per fee payer ([75d164a](https://github.com/cheqd/studio/commit/75d164a4a543b6b0e22cbf763f20dd479cdbc8d1))
* **agent:** add agent routes, validation, auth rules and OpenAPI ([73f1fa8](https://github.com/cheqd/studio/commit/73f1fa8e1aa4b78271a2f9cc57af4d0968e5b8ed))
* **agent:** add agent service, card signing, authority and verification ([564a919](https://github.com/cheqd/studio/commit/564a919120a402d73b2af44758abdf66835a2cd3))
* **engine:** add optional agent capabilities to IdentityEngine ([4e12702](https://github.com/cheqd/studio/commit/4e12702b53d28d642b8c64a237a8092b6d4baa6e))
* implement CredoEngine core behind the engine router ([b8b3424](https://github.com/cheqd/studio/commit/b8b342404be2316bd4cb859d52b6041db3a7e596))
* route new artefacts to Credo, add agents, A2A, staff access policy and analytics (Phase 1) ([#894](https://github.com/cheqd/studio/issues/894)) ([e66baa7](https://github.com/cheqd/studio/commit/e66baa7416f51ba9ebbbc6afe0f24f99e1aa80ec))

### Bug Fixes

* close the merged integration test block and format it ([6fee42b](https://github.com/cheqd/studio/commit/6fee42b5292124b05e971097c9844c4bcbde69a3))
* **docker:** install wget in the Debian runtime image ([32a9e0b](https://github.com/cheqd/studio/commit/32a9e0bae1a5b9e7b19e10604533dd62af57eca0))

## [3.21.0-develop.4](https://github.com/cheqd/studio/compare/3.21.0-develop.3...3.21.0-develop.4) (2026-11-13)

### Bug Fixes

* make the contract recorder dry run send read-only steps only ([aca5184](https://github.com/cheqd/studio/commit/aca5184fe8fc98df36ece453e804f3d2687729e8))

## [3.21.0-develop.3](https://github.com/cheqd/studio/compare/3.21.0-develop.2...3.21.0-develop.3) (2026-11-13)

### Bug Fixes

* enforce issuer ownership on credential revoke, suspend and reinstate ([#885](https://github.com/cheqd/studio/issues/885)) ([243b1f3](https://github.com/cheqd/studio/commit/243b1f3608a4fcd6d24e60af520dce9907ff3de0))

## [3.21.0-develop.2](https://github.com/cheqd/studio/compare/3.21.0-develop.1...3.21.0-develop.2) (2026-11-06)

### Bug Fixes

* **auth:** pass the bearer token, not customer-id, to the M2M JWT verifier ([#875](https://github.com/cheqd/studio/issues/875)) ([11cd7aa](https://github.com/cheqd/studio/commit/11cd7aa14fd2e81ffa848e48cd85f603f6ee5bbc)), closes [#873](https://github.com/cheqd/studio/issues/873) [#874](https://github.com/cheqd/studio/issues/874)
* **auth:** pass the bearer token, not the customer-id header, to the M2M JWT verifier ([942070b](https://github.com/cheqd/studio/commit/942070bd72ae9b8a2ced1b2b2ff2ca4df3cf6a1a)), closes [#873](https://github.com/cheqd/studio/issues/873) [cheqd/studio#874](https://github.com/cheqd/studio/issues/874)

## [3.21.0-develop.1](https://github.com/cheqd/studio/compare/3.20.1-develop.1...3.21.0-develop.1) (2026-11-06)

### Features

* **account:** add an audit log entry for admin-triggered account deletion ([892e3b7](https://github.com/cheqd/studio/commit/892e3b72b6341698710ddab5424bc43a24ced602)), closes [#874](https://github.com/cheqd/studio/issues/874) [cheqd/studio#872](https://github.com/cheqd/studio/issues/872)
* **account:** add POST /account/export-keys for DID and payment-account private keys ([3fae1ab](https://github.com/cheqd/studio/commit/3fae1ab0a4cb3a783aca4ee51b4954fad36a75a3)), closes [cheqd/studio#872](https://github.com/cheqd/studio/issues/872)
* **account:** block a fresh free trial for an email with a prior deleted account ([d2c3a6c](https://github.com/cheqd/studio/commit/d2c3a6c1eefb93039ba92bb4506c470f1caa3207)), closes [cheqd/studio#872](https://github.com/cheqd/studio/issues/872)
* **account:** hard-delete pipeline for self-service and admin account deletion ([0b65196](https://github.com/cheqd/studio/commit/0b65196de40c5e8409bdf5f0da0b2f12e4db62c7)), closes [cheqd/studio#872](https://github.com/cheqd/studio/issues/872)
* **account:** include a summary error string on failed deletion responses ([cc54f44](https://github.com/cheqd/studio/commit/cc54f44d718b9ea6812642fe4c67134915dd1ed8)), closes [cheqd/studio#872](https://github.com/cheqd/studio/issues/872)
* **account:** self-service + admin account deletion, key export, trial-abuse prevention ([#873](https://github.com/cheqd/studio/issues/873)) ([ee327fd](https://github.com/cheqd/studio/commit/ee327fd06d2b5adfc4806849dbf9b4e3013f2967)), closes [#872](https://github.com/cheqd/studio/issues/872)

### Bug Fixes

* **account:** don't call a method on the entity constructor's own argument ([f0ce30e](https://github.com/cheqd/studio/commit/f0ce30e80950b0ebd9acb6a63a0e25df1ba5db85))
* **account:** roll back the deletion record if the DB delete doesn't succeed ([145a907](https://github.com/cheqd/studio/commit/145a9070963719bc3a566c0d4e6c1f4b09cb8e57)), closes [cheqd/studio#872](https://github.com/cheqd/studio/issues/872)
* **server:** log the DB connect failure to stderr, not stdout ([0c906d1](https://github.com/cheqd/studio/commit/0c906d1745fb2da33ee9b50f774b2f6c550be0eb))
* **server:** wait for the DB connection before accepting requests ([118e714](https://github.com/cheqd/studio/commit/118e7149e6b205856754e0638d62e4a8be8e15d8))

## [3.20.1-develop.1](https://github.com/cheqd/studio/compare/3.20.0...3.20.1-develop.1) (2026-11-06)

## [3.20.0](https://github.com/cheqd/studio/compare/3.19.0...3.20.0) (2026-11-04)

### Features

* **account:** remove the automatic testnet top-up on sign-up ([2c34509](https://github.com/cheqd/studio/commit/2c345097287ad386935db49b9aad31fb3e3fcbae))
* **account:** remove the automatic testnet top-up on sign-up ([#858](https://github.com/cheqd/studio/issues/858)) ([a2023a0](https://github.com/cheqd/studio/commit/a2023a0d71d73d1c22acb559b4be426a0281a2c0))
* **auth:** accept ID tokens from CLI apps listed in LOGTO_CLI_APP_IDS ([b34ff96](https://github.com/cheqd/studio/commit/b34ff96e1e7e22174881ad175ba10b9fc006fe38))
* **auth:** accept ID tokens from CLI apps listed in LOGTO_CLI_APP_IDS ([#854](https://github.com/cheqd/studio/issues/854)) ([84c4209](https://github.com/cheqd/studio/commit/84c4209589d07c84bdfede931c272fdd708c8c01))

### Bug Fixes

* **auth:** return 401 for an invalid or revoked API key ([#843](https://github.com/cheqd/studio/issues/843)) ([7681987](https://github.com/cheqd/studio/commit/76819874415f80b243e8548519109a05eb8ab685))
* **auth:** return 401 for an invalid or revoked API key ([#852](https://github.com/cheqd/studio/issues/852)) ([70320e8](https://github.com/cheqd/studio/commit/70320e82c6bc9a107c0bf3bb29ed98cb8274b309))
* **ledger:** return 402 with a funding hint for an unfunded payer ([#844](https://github.com/cheqd/studio/issues/844)) ([ded2d9e](https://github.com/cheqd/studio/commit/ded2d9e95b5491a4c5582d8c6be23ba69ef33d84))
* **ledger:** return 402 with a funding hint for an unfunded payer ([#853](https://github.com/cheqd/studio/issues/853)) ([1c4111a](https://github.com/cheqd/studio/commit/1c4111addd9a0018feafc39a20010cab669f337a)), closes [#839](https://github.com/cheqd/studio/issues/839)

## [3.19.0-develop.3](https://github.com/cheqd/studio/compare/3.19.0-develop.2...3.19.0-develop.3) (2026-11-04)

### Features

* **auth:** accept ID tokens from CLI apps listed in LOGTO_CLI_APP_IDS ([b34ff96](https://github.com/cheqd/studio/commit/b34ff96e1e7e22174881ad175ba10b9fc006fe38))
* **auth:** accept ID tokens from CLI apps listed in LOGTO_CLI_APP_IDS ([#854](https://github.com/cheqd/studio/issues/854)) ([84c4209](https://github.com/cheqd/studio/commit/84c4209589d07c84bdfede931c272fdd708c8c01))

### Bug Fixes

* **auth:** return 401 for an invalid or revoked API key ([#843](https://github.com/cheqd/studio/issues/843)) ([7681987](https://github.com/cheqd/studio/commit/76819874415f80b243e8548519109a05eb8ab685))
* **auth:** return 401 for an invalid or revoked API key ([#852](https://github.com/cheqd/studio/issues/852)) ([70320e8](https://github.com/cheqd/studio/commit/70320e82c6bc9a107c0bf3bb29ed98cb8274b309))
* **ledger:** return 402 with a funding hint for an unfunded payer ([#844](https://github.com/cheqd/studio/issues/844)) ([ded2d9e](https://github.com/cheqd/studio/commit/ded2d9e95b5491a4c5582d8c6be23ba69ef33d84))
* **ledger:** return 402 with a funding hint for an unfunded payer ([#853](https://github.com/cheqd/studio/issues/853)) ([1c4111a](https://github.com/cheqd/studio/commit/1c4111addd9a0018feafc39a20010cab669f337a)), closes [#839](https://github.com/cheqd/studio/issues/839)

## [3.19.0-develop.2](https://github.com/cheqd/studio/compare/3.19.0-develop.1...3.19.0-develop.2) (2026-10-27)

### Features

* **account:** remove the automatic testnet top-up on sign-up ([2c34509](https://github.com/cheqd/studio/commit/2c345097287ad386935db49b9aad31fb3e3fcbae))
* **account:** remove the automatic testnet top-up on sign-up ([#858](https://github.com/cheqd/studio/issues/858)) ([a2023a0](https://github.com/cheqd/studio/commit/a2023a0d71d73d1c22acb559b4be426a0281a2c0))

## [3.19.0-develop.1](https://github.com/cheqd/studio/compare/3.18.0...3.19.0-develop.1) (2026-10-26)

### Features

* warn when credential status is not checked on verify ([4cb33fe](https://github.com/cheqd/studio/commit/4cb33feaf2917eafee19cea7be7aba3073b291a8))
* warn when credential status is not checked on verify ([#850](https://github.com/cheqd/studio/issues/850)) ([5c9c9d1](https://github.com/cheqd/studio/commit/5c9c9d1cf71594756399d032718e90b1203d4c50))

### Bug Fixes

* make Studio start on Node 22 ([86be5d6](https://github.com/cheqd/studio/commit/86be5d6a8d958d04d08baf497a7e423597cb1b5a))
* make Studio start on Node 22 ([#849](https://github.com/cheqd/studio/issues/849)) ([3ecb65d](https://github.com/cheqd/studio/commit/3ecb65d5eee9eb561c1f00d89fc2fe6ee9396a2a)), closes [#848](https://github.com/cheqd/studio/issues/848)

## [3.18.0-develop.6](https://github.com/cheqd/studio/compare/3.18.0-develop.5...3.18.0-develop.6) (2026-10-23)

### Features

* warn when credential status is not checked on verify ([4cb33fe](https://github.com/cheqd/studio/commit/4cb33feaf2917eafee19cea7be7aba3073b291a8))
* warn when credential status is not checked on verify ([#850](https://github.com/cheqd/studio/issues/850)) ([5c9c9d1](https://github.com/cheqd/studio/commit/5c9c9d1cf71594756399d032718e90b1203d4c50))

### Bug Fixes

* make Studio start on Node 22 ([86be5d6](https://github.com/cheqd/studio/commit/86be5d6a8d958d04d08baf497a7e423597cb1b5a))
* make Studio start on Node 22 ([#849](https://github.com/cheqd/studio/issues/849)) ([3ecb65d](https://github.com/cheqd/studio/commit/3ecb65d5eee9eb561c1f00d89fc2fe6ee9396a2a)), closes [#848](https://github.com/cheqd/studio/issues/848)

## [3.18.0](https://github.com/cheqd/studio/compare/3.17.0...3.18.0) (2026-10-14)

### Features

* add a minimum interval between faucet requests per customer ([2d3ebf5](https://github.com/cheqd/studio/commit/2d3ebf55c7503d7fea16da6d9a8b5367ef1b1d87)), closes [#821](https://github.com/cheqd/studio/issues/821)
* add monthly faucet quota service and helpers ([7eef4f7](https://github.com/cheqd/studio/commit/7eef4f751c2c3be17d22d83938bf1d171e747934)), closes [#818](https://github.com/cheqd/studio/issues/818)
* allow API keys on POST /account/faucet with monthly quota ([6ed02c8](https://github.com/cheqd/studio/commit/6ed02c8a0fb7e33209d416acf7bde69c55f9d9d3)), closes [#818](https://github.com/cheqd/studio/issues/818)
* allow API keys on the faucet endpoint with a monthly CHEQ quota ([#819](https://github.com/cheqd/studio/issues/819)) ([17dcb04](https://github.com/cheqd/studio/commit/17dcb049b6c958b1155ebece689383945c05669b)), closes [cheqd/studio-portal#258](https://github.com/cheqd/studio-portal/issues/258)
* apply monthly quota as the per-request limit for explicit faucet amounts ([6979f42](https://github.com/cheqd/studio/commit/6979f428a3204931cc13ccd64ef92e7396b15649)), closes [#818](https://github.com/cheqd/studio/issues/818)
* **db:** add faucetRequest table for monthly faucet quota ([ef43cb1](https://github.com/cheqd/studio/commit/ef43cb1293083ee63971d276d8ea07788d1e9b96)), closes [#818](https://github.com/cheqd/studio/issues/818)
* debit the initial testnet top-up from the monthly faucet quota ([15c8d8c](https://github.com/cheqd/studio/commit/15c8d8c75b3b56e949b4479974d450459972dfc5)), closes [#818](https://github.com/cheqd/studio/issues/818)
* delete faucet request history past a retention period ([038a079](https://github.com/cheqd/studio/commit/038a079107ba9eb17e0ec326319fd9847ea65c81)), closes [#824](https://github.com/cheqd/studio/issues/824)
* faucet address-cap race, retention, logging, tests and entity tidy-ups (follow-ups to [#829](https://github.com/cheqd/studio/issues/829)) ([#830](https://github.com/cheqd/studio/issues/830)) ([766b1cd](https://github.com/cheqd/studio/commit/766b1cdee697aa84e57e4892cf18d361b5825bed)), closes [#823](https://github.com/cheqd/studio/issues/823) [#824](https://github.com/cheqd/studio/issues/824) [#825](https://github.com/cheqd/studio/issues/825) [#826](https://github.com/cheqd/studio/issues/826) [#827](https://github.com/cheqd/studio/issues/827) [#823](https://github.com/cheqd/studio/issues/823) [#824](https://github.com/cheqd/studio/issues/824) [#825](https://github.com/cheqd/studio/issues/825) [#826](https://github.com/cheqd/studio/issues/826) [#827](https://github.com/cheqd/studio/issues/827) [#828](https://github.com/cheqd/studio/issues/828) [#819](https://github.com/cheqd/studio/issues/819)
* faucet cost, burst limiting and reservation status (follow-ups to [#819](https://github.com/cheqd/studio/issues/819)) ([#829](https://github.com/cheqd/studio/issues/829)) ([e7d7b67](https://github.com/cheqd/studio/commit/e7d7b6712b065b7695d1204cb350016a5f7969cb)), closes [#820](https://github.com/cheqd/studio/issues/820) [#821](https://github.com/cheqd/studio/issues/821) [#820](https://github.com/cheqd/studio/issues/820) [#821](https://github.com/cheqd/studio/issues/821) [#822](https://github.com/cheqd/studio/issues/822) [#828](https://github.com/cheqd/studio/issues/828)
* **faucet:** allow funding any valid cheqd testnet address ([7a95c5d](https://github.com/cheqd/studio/commit/7a95c5d3a70d96f8ac3f46f67b1b8b174a8be188))
* **faucet:** fund any cheqd address; top up new testnet accounts once (follow-up to [#830](https://github.com/cheqd/studio/issues/830)) ([#839](https://github.com/cheqd/studio/issues/839)) ([1558ccf](https://github.com/cheqd/studio/commit/1558ccfb14c251e886d80d3dc9facca69bbcdef9)), closes [#819](https://github.com/cheqd/studio/issues/819) [#829](https://github.com/cheqd/studio/issues/829)
* **faucet:** send a default amount when none is requested ([#841](https://github.com/cheqd/studio/issues/841)) ([7864611](https://github.com/cheqd/studio/commit/78646113fc9b3342df3b7206ca1dcd3de928ca51))
* **faucet:** send a default amount when none is requested ([#841](https://github.com/cheqd/studio/issues/841)) ([#842](https://github.com/cheqd/studio/issues/842)) ([18223ce](https://github.com/cheqd/studio/commit/18223ceec25604642c9bc35477c207995df568c1))
* log faucet quota decisions as structured events ([b21176b](https://github.com/cheqd/studio/commit/b21176b0e9db6af4c966ded1f77102cbfa1162a1)), closes [#825](https://github.com/cheqd/studio/issues/825)
* return faucet cap and monthly quota usage from GET /account/balances ([3ba590d](https://github.com/cheqd/studio/commit/3ba590db2409967ac7352d36fd65e5e7625574c9)), closes [#818](https://github.com/cheqd/studio/issues/818)
* track whether each faucet quota reservation completed ([a371bec](https://github.com/cheqd/studio/commit/a371becd0b6f3af23219535b175a8dde226a8b44)), closes [#822](https://github.com/cheqd/studio/issues/822)
* use a single 100k CHEQ cap for faucet balance and monthly quota ([4612b1f](https://github.com/cheqd/studio/commit/4612b1f8cbea0dc11134aaf8335c0c1c66df49fa)), closes [#818](https://github.com/cheqd/studio/issues/818)

### Bug Fixes

* enforce the faucet address cap under the quota lock ([eed180b](https://github.com/cheqd/studio/commit/eed180bc8db908c77db300b254697a78f58b19b6)), closes [#823](https://github.com/cheqd/studio/issues/823)
* **faucet:** keep the initial top-up at 10,000 CHEQ by default ([dc2c0c6](https://github.com/cheqd/studio/commit/dc2c0c66b81049f5a0c0f8be6b343b62bbfdc415))
* **faucet:** top up only newly created testnet accounts; skip on quota ([56d3f25](https://github.com/cheqd/studio/commit/56d3f251484f0ebf16e4203596ec824bb9860f53))
* **swagger:** make the faucet description valid YAML so the endpoint is documented ([7f2f6ac](https://github.com/cheqd/studio/commit/7f2f6ac22568eaecf4773982acb40e677dedd3fb))
* time out the faucet call and warn on invalid faucet config ([9b14df1](https://github.com/cheqd/studio/commit/9b14df18fa1e7e9254c52b9d3af3ca8033d477aa)), closes [#818](https://github.com/cheqd/studio/issues/818)
* use the database clock for every faucet quota decision ([cb6c856](https://github.com/cheqd/studio/commit/cb6c856fb8fbc803c344454eeea9178442821ebb)), closes [#827](https://github.com/cheqd/studio/issues/827)

### Performance Improvements

* cache the Stripe subscription lookup and skip the balance read when quota is used up ([dd408e2](https://github.com/cheqd/studio/commit/dd408e2204ab5b7bcaad70b3ac5c5f07a333ea84)), closes [#820](https://github.com/cheqd/studio/issues/820)

## [3.18.0-develop.5](https://github.com/cheqd/studio/compare/3.18.0-develop.4...3.18.0-develop.5) (2026-10-14)

### Features

* **faucet:** send a default amount when none is requested ([#841](https://github.com/cheqd/studio/issues/841)) ([7864611](https://github.com/cheqd/studio/commit/78646113fc9b3342df3b7206ca1dcd3de928ca51))
* **faucet:** send a default amount when none is requested ([#841](https://github.com/cheqd/studio/issues/841)) ([#842](https://github.com/cheqd/studio/issues/842)) ([18223ce](https://github.com/cheqd/studio/commit/18223ceec25604642c9bc35477c207995df568c1))

## [3.18.0-develop.4](https://github.com/cheqd/studio/compare/3.18.0-develop.3...3.18.0-develop.4) (2026-10-13)

### Features

* **faucet:** allow funding any valid cheqd testnet address ([7a95c5d](https://github.com/cheqd/studio/commit/7a95c5d3a70d96f8ac3f46f67b1b8b174a8be188))
* **faucet:** fund any cheqd address; top up new testnet accounts once (follow-up to [#830](https://github.com/cheqd/studio/issues/830)) ([#839](https://github.com/cheqd/studio/issues/839)) ([1558ccf](https://github.com/cheqd/studio/commit/1558ccfb14c251e886d80d3dc9facca69bbcdef9)), closes [#819](https://github.com/cheqd/studio/issues/819) [#829](https://github.com/cheqd/studio/issues/829)

### Bug Fixes

* **faucet:** keep the initial top-up at 10,000 CHEQ by default ([dc2c0c6](https://github.com/cheqd/studio/commit/dc2c0c66b81049f5a0c0f8be6b343b62bbfdc415))
* **faucet:** top up only newly created testnet accounts; skip on quota ([56d3f25](https://github.com/cheqd/studio/commit/56d3f251484f0ebf16e4203596ec824bb9860f53))
* **swagger:** make the faucet description valid YAML so the endpoint is documented ([7f2f6ac](https://github.com/cheqd/studio/commit/7f2f6ac22568eaecf4773982acb40e677dedd3fb))

## [3.18.0-develop.3](https://github.com/cheqd/studio/compare/3.18.0-develop.2...3.18.0-develop.3) (2026-10-13)

### Features

* delete faucet request history past a retention period ([038a079](https://github.com/cheqd/studio/commit/038a079107ba9eb17e0ec326319fd9847ea65c81)), closes [#824](https://github.com/cheqd/studio/issues/824)
* faucet address-cap race, retention, logging, tests and entity tidy-ups (follow-ups to [#829](https://github.com/cheqd/studio/issues/829)) ([#830](https://github.com/cheqd/studio/issues/830)) ([766b1cd](https://github.com/cheqd/studio/commit/766b1cdee697aa84e57e4892cf18d361b5825bed)), closes [#823](https://github.com/cheqd/studio/issues/823) [#824](https://github.com/cheqd/studio/issues/824) [#825](https://github.com/cheqd/studio/issues/825) [#826](https://github.com/cheqd/studio/issues/826) [#827](https://github.com/cheqd/studio/issues/827) [#823](https://github.com/cheqd/studio/issues/823) [#824](https://github.com/cheqd/studio/issues/824) [#825](https://github.com/cheqd/studio/issues/825) [#826](https://github.com/cheqd/studio/issues/826) [#827](https://github.com/cheqd/studio/issues/827) [#828](https://github.com/cheqd/studio/issues/828) [#819](https://github.com/cheqd/studio/issues/819)
* log faucet quota decisions as structured events ([b21176b](https://github.com/cheqd/studio/commit/b21176b0e9db6af4c966ded1f77102cbfa1162a1)), closes [#825](https://github.com/cheqd/studio/issues/825)

### Bug Fixes

* enforce the faucet address cap under the quota lock ([eed180b](https://github.com/cheqd/studio/commit/eed180bc8db908c77db300b254697a78f58b19b6)), closes [#823](https://github.com/cheqd/studio/issues/823)
* use the database clock for every faucet quota decision ([cb6c856](https://github.com/cheqd/studio/commit/cb6c856fb8fbc803c344454eeea9178442821ebb)), closes [#827](https://github.com/cheqd/studio/issues/827)

## [3.18.0-develop.2](https://github.com/cheqd/studio/compare/3.18.0-develop.1...3.18.0-develop.2) (2026-10-13)

### Features

* add a minimum interval between faucet requests per customer ([2d3ebf5](https://github.com/cheqd/studio/commit/2d3ebf55c7503d7fea16da6d9a8b5367ef1b1d87)), closes [#821](https://github.com/cheqd/studio/issues/821)
* faucet cost, burst limiting and reservation status (follow-ups to [#819](https://github.com/cheqd/studio/issues/819)) ([#829](https://github.com/cheqd/studio/issues/829)) ([e7d7b67](https://github.com/cheqd/studio/commit/e7d7b6712b065b7695d1204cb350016a5f7969cb)), closes [#820](https://github.com/cheqd/studio/issues/820) [#821](https://github.com/cheqd/studio/issues/821) [#820](https://github.com/cheqd/studio/issues/820) [#821](https://github.com/cheqd/studio/issues/821) [#822](https://github.com/cheqd/studio/issues/822) [#828](https://github.com/cheqd/studio/issues/828)
* track whether each faucet quota reservation completed ([a371bec](https://github.com/cheqd/studio/commit/a371becd0b6f3af23219535b175a8dde226a8b44)), closes [#822](https://github.com/cheqd/studio/issues/822)

### Performance Improvements

* cache the Stripe subscription lookup and skip the balance read when quota is used up ([dd408e2](https://github.com/cheqd/studio/commit/dd408e2204ab5b7bcaad70b3ac5c5f07a333ea84)), closes [#820](https://github.com/cheqd/studio/issues/820)

## [3.18.0-develop.1](https://github.com/cheqd/studio/compare/3.17.0...3.18.0-develop.1) (2026-10-13)

### Features

* add monthly faucet quota service and helpers ([7eef4f7](https://github.com/cheqd/studio/commit/7eef4f751c2c3be17d22d83938bf1d171e747934)), closes [#818](https://github.com/cheqd/studio/issues/818)
* allow API keys on POST /account/faucet with monthly quota ([6ed02c8](https://github.com/cheqd/studio/commit/6ed02c8a0fb7e33209d416acf7bde69c55f9d9d3)), closes [#818](https://github.com/cheqd/studio/issues/818)
* allow API keys on the faucet endpoint with a monthly CHEQ quota ([#819](https://github.com/cheqd/studio/issues/819)) ([17dcb04](https://github.com/cheqd/studio/commit/17dcb049b6c958b1155ebece689383945c05669b)), closes [cheqd/studio-portal#258](https://github.com/cheqd/studio-portal/issues/258)
* apply monthly quota as the per-request limit for explicit faucet amounts ([6979f42](https://github.com/cheqd/studio/commit/6979f428a3204931cc13ccd64ef92e7396b15649)), closes [#818](https://github.com/cheqd/studio/issues/818)
* **db:** add faucetRequest table for monthly faucet quota ([ef43cb1](https://github.com/cheqd/studio/commit/ef43cb1293083ee63971d276d8ea07788d1e9b96)), closes [#818](https://github.com/cheqd/studio/issues/818)
* debit the initial testnet top-up from the monthly faucet quota ([15c8d8c](https://github.com/cheqd/studio/commit/15c8d8c75b3b56e949b4479974d450459972dfc5)), closes [#818](https://github.com/cheqd/studio/issues/818)
* return faucet cap and monthly quota usage from GET /account/balances ([3ba590d](https://github.com/cheqd/studio/commit/3ba590db2409967ac7352d36fd65e5e7625574c9)), closes [#818](https://github.com/cheqd/studio/issues/818)
* use a single 100k CHEQ cap for faucet balance and monthly quota ([4612b1f](https://github.com/cheqd/studio/commit/4612b1f8cbea0dc11134aaf8335c0c1c66df49fa)), closes [#818](https://github.com/cheqd/studio/issues/818)

### Bug Fixes

* time out the faucet call and warn on invalid faucet config ([9b14df1](https://github.com/cheqd/studio/commit/9b14df18fa1e7e9254c52b9d3af3ca8033d477aa)), closes [#818](https://github.com/cheqd/studio/issues/818)

## [3.17.0](https://github.com/cheqd/studio/compare/3.16.1...3.17.0) (2026-09-29)

### Features

* **account:** add GET /account/balances with CHEQ/USD conversion ([bfc013e](https://github.com/cheqd/studio/commit/bfc013e27fbc08a8b0cfa5a6b5882e2ca7ec953b))
* **account:** add GET /account/balances with CHEQ/USD conversion ([#814](https://github.com/cheqd/studio/issues/814)) ([6a2510e](https://github.com/cheqd/studio/commit/6a2510e853deee87fe871fedf9a11cab27a12bb1))
* Add Faucet API access headers ([#810](https://github.com/cheqd/studio/issues/810)) ([59d9f7e](https://github.com/cheqd/studio/commit/59d9f7e1de9d6a7290c4fa5a3232f404559a1985))
* add guarded Stripe plan migration ([#816](https://github.com/cheqd/studio/issues/816)) ([e4e495d](https://github.com/cheqd/studio/commit/e4e495dbb51d6432c6389a66aab807412f304a9b))
* Align Basic/Build plans and add testnet faucet API ([#811](https://github.com/cheqd/studio/issues/811)) ([7b00c1f](https://github.com/cheqd/studio/commit/7b00c1f3a6f6bb6cf2c9492a1c56dc0628de8b75))
* Start Basic plan as trial for new Studio accounts ([#812](https://github.com/cheqd/studio/issues/812)) ([52c2249](https://github.com/cheqd/studio/commit/52c224953b05addb9e3375064a4bd0151c39d689))

### Bug Fixes

* Add missing body parameters for faucet topup requests ([#813](https://github.com/cheqd/studio/issues/813)) ([a61bfd5](https://github.com/cheqd/studio/commit/a61bfd5048ae8aea9a433f82f378fbc8c5c6ff90))
* Improve error-handling for faucet requests ([89ed790](https://github.com/cheqd/studio/commit/89ed79048ecf71ef91b9e3537d166f8ae2d615da))
* revert semantic-release version for node 20 ([0915874](https://github.com/cheqd/studio/commit/09158742ef0136db91caa92b55fc4ee7e3dae577))
* **test:** correct no-auth spec matching in Playwright projects ([348251a](https://github.com/cheqd/studio/commit/348251a1309a05497a0b85d04c12ef7d0118675c))
* **test:** move credential verify test out of no-auth suite ([36bae65](https://github.com/cheqd/studio/commit/36bae6588d2269fc955b29c8df31a87b80642687))

## [3.17.0-develop.7](https://github.com/cheqd/studio/compare/3.17.0-develop.6...3.17.0-develop.7) (2026-09-29)

### Features

* add guarded Stripe plan migration ([#816](https://github.com/cheqd/studio/issues/816)) ([e4e495d](https://github.com/cheqd/studio/commit/e4e495dbb51d6432c6389a66aab807412f304a9b))

## [3.17.0-develop.6](https://github.com/cheqd/studio/compare/3.17.0-develop.5...3.17.0-develop.6) (2026-09-22)

### Features

* **account:** add GET /account/balances with CHEQ/USD conversion ([bfc013e](https://github.com/cheqd/studio/commit/bfc013e27fbc08a8b0cfa5a6b5882e2ca7ec953b))
* **account:** add GET /account/balances with CHEQ/USD conversion ([#814](https://github.com/cheqd/studio/issues/814)) ([6a2510e](https://github.com/cheqd/studio/commit/6a2510e853deee87fe871fedf9a11cab27a12bb1))

### Bug Fixes

* **test:** correct no-auth spec matching in Playwright projects ([348251a](https://github.com/cheqd/studio/commit/348251a1309a05497a0b85d04c12ef7d0118675c))
* **test:** move credential verify test out of no-auth suite ([36bae65](https://github.com/cheqd/studio/commit/36bae6588d2269fc955b29c8df31a87b80642687))

## [3.17.0-develop.5](https://github.com/cheqd/studio/compare/3.17.0-develop.4...3.17.0-develop.5) (2026-09-03)

### Bug Fixes

* Improve error-handling for faucet requests ([89ed790](https://github.com/cheqd/studio/commit/89ed79048ecf71ef91b9e3537d166f8ae2d615da))

## [3.17.0-develop.4](https://github.com/cheqd/studio/compare/3.17.0-develop.3...3.17.0-develop.4) (2026-09-03)

### Bug Fixes

* Add missing body parameters for faucet topup requests ([#813](https://github.com/cheqd/studio/issues/813)) ([a61bfd5](https://github.com/cheqd/studio/commit/a61bfd5048ae8aea9a433f82f378fbc8c5c6ff90))

## [3.17.0-develop.3](https://github.com/cheqd/studio/compare/3.17.0-develop.2...3.17.0-develop.3) (2026-05-19)

### Features

* Start Basic plan as trial for new Studio accounts ([#812](https://github.com/cheqd/studio/issues/812)) ([52c2249](https://github.com/cheqd/studio/commit/52c224953b05addb9e3375064a4bd0151c39d689))

## [3.17.0-develop.2](https://github.com/cheqd/studio/compare/3.17.0-develop.1...3.17.0-develop.2) (2026-05-19)

### Features

* Align Basic/Build plans and add testnet faucet API ([#811](https://github.com/cheqd/studio/issues/811)) ([7b00c1f](https://github.com/cheqd/studio/commit/7b00c1f3a6f6bb6cf2c9492a1c56dc0628de8b75))

## [3.17.0-develop.1](https://github.com/cheqd/studio/compare/3.16.2-develop.1...3.17.0-develop.1) (2026-04-21)

### Features

* Add Faucet API access headers ([#810](https://github.com/cheqd/studio/issues/810)) ([59d9f7e](https://github.com/cheqd/studio/commit/59d9f7e1de9d6a7290c4fa5a3232f404559a1985))

## [3.16.2-develop.1](https://github.com/cheqd/studio/compare/3.16.1...3.16.2-develop.1) (2026-02-24)

### Bug Fixes

* revert semantic-release version for node 20 ([0915874](https://github.com/cheqd/studio/commit/09158742ef0136db91caa92b55fc4ee7e3dae577))

## [3.16.1](https://github.com/cheqd/studio/compare/3.16.0...3.16.1) (2026-02-19)

### Bug Fixes

* Include statuslistId in create api ([#785](https://github.com/cheqd/studio/issues/785)) ([c2acb32](https://github.com/cheqd/studio/commit/c2acb325a049226e750a01e2984b1c2807b29092))
* Multipurpose status max value ([#784](https://github.com/cheqd/studio/issues/784)) ([613665a](https://github.com/cheqd/studio/commit/613665acda0c88843ec0d4ffbcc29044c9147884))
* Multipurpose status value validation ([#783](https://github.com/cheqd/studio/issues/783)) ([235a34b](https://github.com/cheqd/studio/commit/235a34b600ecee80cd4805eddcbf9dcf265f4a30))
* parse statusAction ([#787](https://github.com/cheqd/studio/issues/787)) ([d00eef7](https://github.com/cheqd/studio/commit/d00eef77fcb7d3c3ca1768b4cc1b02a01ee77949))
* Support number for status action ([#786](https://github.com/cheqd/studio/issues/786)) ([ca74860](https://github.com/cheqd/studio/commit/ca74860db21d7bb224a7f7f7b6115d83ecd6526d))

## [3.16.1-develop.6](https://github.com/cheqd/studio/compare/3.16.1-develop.5...3.16.1-develop.6) (2026-02-16)

## [3.16.1-develop.5](https://github.com/cheqd/studio/compare/3.16.1-develop.4...3.16.1-develop.5) (2026-02-05)

### Bug Fixes

* parse statusAction ([#787](https://github.com/cheqd/studio/issues/787)) ([d00eef7](https://github.com/cheqd/studio/commit/d00eef77fcb7d3c3ca1768b4cc1b02a01ee77949))

## [3.16.1-develop.4](https://github.com/cheqd/studio/compare/3.16.1-develop.3...3.16.1-develop.4) (2026-02-05)

### Bug Fixes

* Support number for status action ([#786](https://github.com/cheqd/studio/issues/786)) ([ca74860](https://github.com/cheqd/studio/commit/ca74860db21d7bb224a7f7f7b6115d83ecd6526d))

## [3.16.1-develop.3](https://github.com/cheqd/studio/compare/3.16.1-develop.2...3.16.1-develop.3) (2026-02-05)

### Bug Fixes

* Include statuslistId in create api ([#785](https://github.com/cheqd/studio/issues/785)) ([c2acb32](https://github.com/cheqd/studio/commit/c2acb325a049226e750a01e2984b1c2807b29092))

## [3.16.1-develop.2](https://github.com/cheqd/studio/compare/3.16.1-develop.1...3.16.1-develop.2) (2026-02-04)

### Bug Fixes

* Multipurpose status max value ([#784](https://github.com/cheqd/studio/issues/784)) ([613665a](https://github.com/cheqd/studio/commit/613665acda0c88843ec0d4ffbcc29044c9147884))

## [3.16.1-develop.1](https://github.com/cheqd/studio/compare/3.16.0...3.16.1-develop.1) (2026-02-03)

### Bug Fixes

* Multipurpose status value validation ([#783](https://github.com/cheqd/studio/issues/783)) ([235a34b](https://github.com/cheqd/studio/commit/235a34b600ecee80cd4805eddcbf9dcf265f4a30))

## [3.16.0](https://github.com/cheqd/studio/compare/3.15.1...3.16.0) (2026-01-20)

### Features

* Add account analytics ([#773](https://github.com/cheqd/studio/issues/773)) ([3eee28c](https://github.com/cheqd/studio/commit/3eee28c79f6588078466eeedb0306e2a946969c7))
* Add bulk status validation support [DEV-5538] ([#761](https://github.com/cheqd/studio/issues/761)) ([01ba23e](https://github.com/cheqd/studio/commit/01ba23ea82a89bb6cc1941975a7cc68e9d26e395))
* Add network query param in analytics ([#774](https://github.com/cheqd/studio/issues/774)) ([ebc1742](https://github.com/cheqd/studio/commit/ebc1742c38f5b59aa2cc4f4f7d48f093683fd827))
* Store received creds [DEV-5606] ([#778](https://github.com/cheqd/studio/issues/778)) ([9e00829](https://github.com/cheqd/studio/commit/9e00829011ffaf66052d5390daf6b73218033f55))

### Bug Fixes

* add pagination to credentials/received ([#781](https://github.com/cheqd/studio/issues/781)) ([dfa9817](https://github.com/cheqd/studio/commit/dfa981786569b1a7467709a97296c1013848163d)), closes [#780](https://github.com/cheqd/studio/issues/780)
* add verification for dock credentials [DEV-5539] ([#764](https://github.com/cheqd/studio/issues/764)) ([169cc5c](https://github.com/cheqd/studio/commit/169cc5c01698b3afaf9c92eb430675b066a094ab))
* emergency:  test case ([24ee626](https://github.com/cheqd/studio/commit/24ee6267b558bfa1559247be114e2d6e7671f1d2))
* Invalid param in list accreditation ([#776](https://github.com/cheqd/studio/issues/776)) ([74eec7b](https://github.com/cheqd/studio/commit/74eec7bf62b2584bd15b76058869d05264b78bca))
* Optimise accreditation permutations ([#772](https://github.com/cheqd/studio/issues/772)) ([4b70360](https://github.com/cheqd/studio/commit/4b70360a969837d41ecb82e6243f6fedff5cc204))
* Parse credential jwt in verifyCredential for statuslist ([#763](https://github.com/cheqd/studio/issues/763)) ([db1efe5](https://github.com/cheqd/studio/commit/db1efe5e8c1ede8d6a6b5a377404a028b896bd72))
* pass accept header for issuance ([e33c7c4](https://github.com/cheqd/studio/commit/e33c7c4a16499c0b58ee9a8b3a7cc4afa85da8fc))
* Provide issuedCredentialId for re-issuance ([#762](https://github.com/cheqd/studio/issues/762)) ([02add4f](https://github.com/cheqd/studio/commit/02add4fb5b6b7ab81b5bc325e6bc3bde573a6045))
* Stop loop at invalid accreditor status ([#777](https://github.com/cheqd/studio/issues/777)) ([109d312](https://github.com/cheqd/studio/commit/109d312dadd753f10a1480eaa14d7031b255a14e))
* stripe webhook condition ([#771](https://github.com/cheqd/studio/issues/771)) ([f47cd4d](https://github.com/cheqd/studio/commit/f47cd4df4f732b07f7629853c296872f858e77e7))
* Update status code for deactivated controller ([#782](https://github.com/cheqd/studio/issues/782)) ([ddf5d5f](https://github.com/cheqd/studio/commit/ddf5d5f59d0e10f5f5cff2b86ae9b95df732a420))
* Use providerCredentialId for trackingMap ([#770](https://github.com/cheqd/studio/issues/770)) ([0300aca](https://github.com/cheqd/studio/commit/0300acafdf7493c9312b16fcb009b97fcf1515c0))
* Verify status in accreditation at each trust level ([#775](https://github.com/cheqd/studio/issues/775)) ([dc230e1](https://github.com/cheqd/studio/commit/dc230e1de0da366e6d990345378ea1de16a67758))

### Performance Improvements

* Optimise list accreditations ([#766](https://github.com/cheqd/studio/issues/766)) ([c703554](https://github.com/cheqd/studio/commit/c703554b1806726baf82df8e13e62c4c25864683))
* Optimize accreditation issue and verify api ([#769](https://github.com/cheqd/studio/issues/769)) ([a485831](https://github.com/cheqd/studio/commit/a4858316e5eea2968699901ce6c2d812280c85dd))

## [3.16.0-develop.15](https://github.com/cheqd/studio/compare/3.16.0-develop.14...3.16.0-develop.15) (2026-01-19)

## [3.16.0-develop.14](https://github.com/cheqd/studio/compare/3.16.0-develop.13...3.16.0-develop.14) (2026-01-19)

### Bug Fixes

* pass accept header for issuance ([e33c7c4](https://github.com/cheqd/studio/commit/e33c7c4a16499c0b58ee9a8b3a7cc4afa85da8fc))
* Update status code for deactivated controller ([#782](https://github.com/cheqd/studio/issues/782)) ([ddf5d5f](https://github.com/cheqd/studio/commit/ddf5d5f59d0e10f5f5cff2b86ae9b95df732a420))

## [3.16.0-develop.13](https://github.com/cheqd/studio/compare/3.16.0-develop.12...3.16.0-develop.13) (2026-01-07)

### Bug Fixes

* add pagination to credentials/received ([#781](https://github.com/cheqd/studio/issues/781)) ([dfa9817](https://github.com/cheqd/studio/commit/dfa981786569b1a7467709a97296c1013848163d)), closes [#780](https://github.com/cheqd/studio/issues/780)
* emergency:  test case ([24ee626](https://github.com/cheqd/studio/commit/24ee6267b558bfa1559247be114e2d6e7671f1d2))

## [3.16.0-develop.12](https://github.com/cheqd/studio/compare/3.16.0-develop.11...3.16.0-develop.12) (2026-01-05)

### Features

* Store received creds [DEV-5606] ([#778](https://github.com/cheqd/studio/issues/778)) ([9e00829](https://github.com/cheqd/studio/commit/9e00829011ffaf66052d5390daf6b73218033f55))

## [3.16.0-develop.11](https://github.com/cheqd/studio/compare/3.16.0-develop.10...3.16.0-develop.11) (2025-12-22)

### Bug Fixes

* Stop loop at invalid accreditor status ([#777](https://github.com/cheqd/studio/issues/777)) ([109d312](https://github.com/cheqd/studio/commit/109d312dadd753f10a1480eaa14d7031b255a14e))

## [3.16.0-develop.10](https://github.com/cheqd/studio/compare/3.16.0-develop.9...3.16.0-develop.10) (2025-12-22)

### Bug Fixes

* Invalid param in list accreditation ([#776](https://github.com/cheqd/studio/issues/776)) ([74eec7b](https://github.com/cheqd/studio/commit/74eec7bf62b2584bd15b76058869d05264b78bca))

## [3.16.0-develop.9](https://github.com/cheqd/studio/compare/3.16.0-develop.8...3.16.0-develop.9) (2025-12-19)

### Bug Fixes

* Verify status in accreditation at each trust level ([#775](https://github.com/cheqd/studio/issues/775)) ([dc230e1](https://github.com/cheqd/studio/commit/dc230e1de0da366e6d990345378ea1de16a67758))

## [3.16.0-develop.8](https://github.com/cheqd/studio/compare/3.16.0-develop.7...3.16.0-develop.8) (2025-12-17)

### Bug Fixes

* stripe webhook condition ([#771](https://github.com/cheqd/studio/issues/771)) ([f47cd4d](https://github.com/cheqd/studio/commit/f47cd4df4f732b07f7629853c296872f858e77e7))

## [3.16.0-develop.7](https://github.com/cheqd/studio/compare/3.16.0-develop.6...3.16.0-develop.7) (2025-12-17)

### Features

* Add network query param in analytics ([#774](https://github.com/cheqd/studio/issues/774)) ([ebc1742](https://github.com/cheqd/studio/commit/ebc1742c38f5b59aa2cc4f4f7d48f093683fd827))

## [3.16.0-develop.6](https://github.com/cheqd/studio/compare/3.16.0-develop.5...3.16.0-develop.6) (2025-12-17)

### Features

* Add account analytics ([#773](https://github.com/cheqd/studio/issues/773)) ([3eee28c](https://github.com/cheqd/studio/commit/3eee28c79f6588078466eeedb0306e2a946969c7))

## [3.16.0-develop.5](https://github.com/cheqd/studio/compare/3.16.0-develop.4...3.16.0-develop.5) (2025-12-17)

### Bug Fixes

* Optimise accreditation permutations ([#772](https://github.com/cheqd/studio/issues/772)) ([4b70360](https://github.com/cheqd/studio/commit/4b70360a969837d41ecb82e6243f6fedff5cc204))

## [3.16.0-develop.4](https://github.com/cheqd/studio/compare/3.16.0-develop.3...3.16.0-develop.4) (2025-12-16)

### Bug Fixes

* Use providerCredentialId for trackingMap ([#770](https://github.com/cheqd/studio/issues/770)) ([0300aca](https://github.com/cheqd/studio/commit/0300acafdf7493c9312b16fcb009b97fcf1515c0))

## [3.16.0-develop.3](https://github.com/cheqd/studio/compare/3.16.0-develop.2...3.16.0-develop.3) (2025-12-16)

### Performance Improvements

* Optimize accreditation issue and verify api ([#769](https://github.com/cheqd/studio/issues/769)) ([a485831](https://github.com/cheqd/studio/commit/a4858316e5eea2968699901ce6c2d812280c85dd))

## [3.16.0-develop.2](https://github.com/cheqd/studio/compare/3.16.0-develop.1...3.16.0-develop.2) (2025-12-12)

### Bug Fixes

* add verification for dock credentials [DEV-5539] ([#764](https://github.com/cheqd/studio/issues/764)) ([169cc5c](https://github.com/cheqd/studio/commit/169cc5c01698b3afaf9c92eb430675b066a094ab))
* Parse credential jwt in verifyCredential for statuslist ([#763](https://github.com/cheqd/studio/issues/763)) ([db1efe5](https://github.com/cheqd/studio/commit/db1efe5e8c1ede8d6a6b5a377404a028b896bd72))

### Performance Improvements

* Optimise list accreditations ([#766](https://github.com/cheqd/studio/issues/766)) ([c703554](https://github.com/cheqd/studio/commit/c703554b1806726baf82df8e13e62c4c25864683))

## [3.16.0-develop.1](https://github.com/cheqd/studio/compare/3.15.2-develop.1...3.16.0-develop.1) (2025-12-05)

### Features

* Add bulk status validation support [DEV-5538] ([#761](https://github.com/cheqd/studio/issues/761)) ([01ba23e](https://github.com/cheqd/studio/commit/01ba23ea82a89bb6cc1941975a7cc68e9d26e395))

## [3.15.2-develop.1](https://github.com/cheqd/studio/compare/3.15.1...3.15.2-develop.1) (2025-12-05)

### Bug Fixes

* Provide issuedCredentialId for re-issuance ([#762](https://github.com/cheqd/studio/issues/762)) ([02add4f](https://github.com/cheqd/studio/commit/02add4fb5b6b7ab81b5bc325e6bc3bde573a6045))

## [3.15.1](https://github.com/cheqd/studio/compare/3.15.0...3.15.1) (2025-12-01)

## [3.15.1-develop.1](https://github.com/cheqd/studio/compare/3.15.0...3.15.1-develop.1) (2025-12-01)

## [3.15.0](https://github.com/cheqd/studio/compare/3.14.0...3.15.0) (2025-11-27)

### Features

* Add new users to Mailchimp product list [DEV-5409] ([#754](https://github.com/cheqd/studio/issues/754)) ([e011c3c](https://github.com/cheqd/studio/commit/e011c3c4d69afdc8e628471ffc8fb50c960885cd))
* Add revocation registry management [DEV-5439] ([#752](https://github.com/cheqd/studio/issues/752)) ([a183b58](https://github.com/cheqd/studio/commit/a183b586a9592c567bedd04ad5f6638427cf9fef)), closes [#755](https://github.com/cheqd/studio/issues/755)
* Update issued credential status on statuslist updates ([#759](https://github.com/cheqd/studio/issues/759)) ([5e781e0](https://github.com/cheqd/studio/commit/5e781e067345ac2e6777ebc9902d5ab6a781d000))
* v3.15.0 beta ([af9d5ec](https://github.com/cheqd/studio/commit/af9d5ec3a2e7fa7244ca04dc7dae077613539c18))

### Bug Fixes

* DidArray validation & Add key/verification-method helper api [DEV-5088] ([#745](https://github.com/cheqd/studio/issues/745)) ([c8ede21](https://github.com/cheqd/studio/commit/c8ede214df6a982d83d469a786e69a2a63f6aa73))
* Resolve faucet requests errors ([#760](https://github.com/cheqd/studio/issues/760)) ([ab55e7c](https://github.com/cheqd/studio/commit/ab55e7cfd9fa8ffdedd4c222de9f05895dee4050))

## [3.15.0-develop.5](https://github.com/cheqd/studio/compare/3.15.0-develop.4...3.15.0-develop.5) (2025-11-27)

### Bug Fixes

* Resolve faucet requests errors ([#760](https://github.com/cheqd/studio/issues/760)) ([ab55e7c](https://github.com/cheqd/studio/commit/ab55e7cfd9fa8ffdedd4c222de9f05895dee4050))

## [3.15.0-develop.4](https://github.com/cheqd/studio/compare/3.15.0-develop.3...3.15.0-develop.4) (2025-11-26)

### Features

* Update issued credential status on statuslist updates ([#759](https://github.com/cheqd/studio/issues/759)) ([5e781e0](https://github.com/cheqd/studio/commit/5e781e067345ac2e6777ebc9902d5ab6a781d000))

## [3.15.0-develop.3](https://github.com/cheqd/studio/compare/3.15.0-develop.2...3.15.0-develop.3) (2025-11-25)

### Bug Fixes

* DidArray validation & Add key/verification-method helper api [DEV-5088] ([#745](https://github.com/cheqd/studio/issues/745)) ([c8ede21](https://github.com/cheqd/studio/commit/c8ede214df6a982d83d469a786e69a2a63f6aa73))

## [3.15.0-develop.2](https://github.com/cheqd/studio/compare/3.15.0-develop.1...3.15.0-develop.2) (2025-11-20)

### Features

* Add revocation registry management [DEV-5439] ([#752](https://github.com/cheqd/studio/issues/752)) ([a183b58](https://github.com/cheqd/studio/commit/a183b586a9592c567bedd04ad5f6638427cf9fef)), closes [#755](https://github.com/cheqd/studio/issues/755)
* v3.15.0 beta ([af9d5ec](https://github.com/cheqd/studio/commit/af9d5ec3a2e7fa7244ca04dc7dae077613539c18))

## [3.15.0-develop.1](https://github.com/cheqd/studio/compare/3.14.0...3.15.0-develop.1) (2025-11-10)

### Features

* Add new users to Mailchimp product list [DEV-5409] ([#754](https://github.com/cheqd/studio/issues/754)) ([e011c3c](https://github.com/cheqd/studio/commit/e011c3c4d69afdc8e628471ffc8fb50c960885cd))

## [3.14.0](https://github.com/cheqd/studio/compare/3.13.0...3.14.0) (2025-11-07)

### Features

* add update issued credential api ([#751](https://github.com/cheqd/studio/issues/751)) ([9f93244](https://github.com/cheqd/studio/commit/9f93244af3db1fcbd097bcf50a4503bd7f0f95d7))
* IssuedCredential table and apis [DEV-5380] [DEV-5356] ([#748](https://github.com/cheqd/studio/issues/748)) ([93a3a7d](https://github.com/cheqd/studio/commit/93a3a7dcebf7ff1662f6bfa0cb03dbe882a6d23c)), closes [#749](https://github.com/cheqd/studio/issues/749)

### Bug Fixes

* additional parameter for provider test  ([#753](https://github.com/cheqd/studio/issues/753)) ([8f40ad5](https://github.com/cheqd/studio/commit/8f40ad5651e4d7441f09797933546df44a24ccf3))

## [3.14.0-develop.3](https://github.com/cheqd/studio/compare/3.14.0-develop.2...3.14.0-develop.3) (2025-11-03)

### Bug Fixes

* additional parameter for provider test  ([#753](https://github.com/cheqd/studio/issues/753)) ([8f40ad5](https://github.com/cheqd/studio/commit/8f40ad5651e4d7441f09797933546df44a24ccf3))

## [3.14.0-develop.2](https://github.com/cheqd/studio/compare/3.14.0-develop.1...3.14.0-develop.2) (2025-10-28)

### Features

* add update issued credential api ([#751](https://github.com/cheqd/studio/issues/751)) ([9f93244](https://github.com/cheqd/studio/commit/9f93244af3db1fcbd097bcf50a4503bd7f0f95d7))

## [3.14.0-develop.1](https://github.com/cheqd/studio/compare/3.13.1-develop.1...3.14.0-develop.1) (2025-10-24)

### Features

* IssuedCredential table and apis [DEV-5380] [DEV-5356] ([#748](https://github.com/cheqd/studio/issues/748)) ([93a3a7d](https://github.com/cheqd/studio/commit/93a3a7dcebf7ff1662f6bfa0cb03dbe882a6d23c)), closes [#749](https://github.com/cheqd/studio/issues/749)

## [3.13.1-develop.1](https://github.com/cheqd/studio/compare/3.13.0...3.13.1-develop.1) (2025-10-23)

## [3.13.0](https://github.com/cheqd/studio/compare/3.12.1...3.13.0) (2025-10-21)

### Features

* Add provider import did api ([#732](https://github.com/cheqd/studio/issues/732)) ([5e06156](https://github.com/cheqd/studio/commit/5e06156136b5bb77c4395411d5f036c09482d649))
* Auto import did if not found in provider [DEV-5294] ([#733](https://github.com/cheqd/studio/issues/733)) ([36c267d](https://github.com/cheqd/studio/commit/36c267ddcbc6b154d21a2164c347b8f5254678f5))
* external provider support [DEV-5219] ([#725](https://github.com/cheqd/studio/issues/725)) ([3576af0](https://github.com/cheqd/studio/commit/3576af00639e194c942e8378a23790cf0df4bfdb))
* Include metadata as option in did/list ([#734](https://github.com/cheqd/studio/issues/734)) ([1287017](https://github.com/cheqd/studio/commit/12870171e46463b9093cb0ccd22b3ba996ce559a))
* Init dock integration [DEV-5224] ([#729](https://github.com/cheqd/studio/issues/729)) ([fbdcddd](https://github.com/cheqd/studio/commit/fbdcddd8ba1bcf3051372cfa9900e8942baa766d))

### Bug Fixes

* Add missing relation in account/create [DEV-5360] ([#744](https://github.com/cheqd/studio/issues/744)) ([1d76da2](https://github.com/cheqd/studio/commit/1d76da2782633f792029e50fec6b9ec5a8f41e57))
* Apply encoded uri login in all resourceName queries [DEV-5324] ([#741](https://github.com/cheqd/studio/issues/741)) ([1ebee17](https://github.com/cheqd/studio/commit/1ebee175c2611eae262bd6b266041f21b7d08bf2))
* dock credential issuance check ([#742](https://github.com/cheqd/studio/issues/742)) ([787f707](https://github.com/cheqd/studio/commit/787f7076902ff50d4415c026a4dbd44898b78f86))
* dock issuance && swagger update ([#737](https://github.com/cheqd/studio/issues/737)) ([7c3650a](https://github.com/cheqd/studio/commit/7c3650a2047af96bc7dc6df7a131cbb435d41f00))
* env vars injection in docker ([#743](https://github.com/cheqd/studio/issues/743)) ([e501c83](https://github.com/cheqd/studio/commit/e501c83fa3fb38d6f8982441050b18fcef4d5baa))
* Fix multibase encoding in export ([#735](https://github.com/cheqd/studio/issues/735)) ([5001544](https://github.com/cheqd/studio/commit/50015440a1bfa447e05642fe088594a36613f876))
* Fix vm type in export ([#736](https://github.com/cheqd/studio/issues/736)) ([0a8bbc1](https://github.com/cheqd/studio/commit/0a8bbc1a0aaf32ce2a92d46c7975f88d7f7f67b4))
* parse only escaped JSON in list did ([#740](https://github.com/cheqd/studio/issues/740)) ([d013d3f](https://github.com/cheqd/studio/commit/d013d3f8eb6c374a25fab5108e42905b42fa4aa8))
* UI bugs and default assertionMethod [DEV-5287] ([#731](https://github.com/cheqd/studio/issues/731)) ([a702c70](https://github.com/cheqd/studio/commit/a702c70067a1296508bf53a4137186a57aeaf9e4))

## [3.13.0-develop.12](https://github.com/cheqd/studio/compare/3.13.0-develop.11...3.13.0-develop.12) (2025-10-13)

### Bug Fixes

* Add missing relation in account/create [DEV-5360] ([#744](https://github.com/cheqd/studio/issues/744)) ([1d76da2](https://github.com/cheqd/studio/commit/1d76da2782633f792029e50fec6b9ec5a8f41e57))

## [3.13.0-develop.11](https://github.com/cheqd/studio/compare/3.13.0-develop.10...3.13.0-develop.11) (2025-10-08)

### Bug Fixes

* env vars injection in docker ([#743](https://github.com/cheqd/studio/issues/743)) ([e501c83](https://github.com/cheqd/studio/commit/e501c83fa3fb38d6f8982441050b18fcef4d5baa))

## [3.13.0-develop.10](https://github.com/cheqd/studio/compare/3.13.0-develop.9...3.13.0-develop.10) (2025-10-08)

### Bug Fixes

* dock credential issuance check ([#742](https://github.com/cheqd/studio/issues/742)) ([787f707](https://github.com/cheqd/studio/commit/787f7076902ff50d4415c026a4dbd44898b78f86))

## [3.13.0-develop.9](https://github.com/cheqd/studio/compare/3.13.0-develop.8...3.13.0-develop.9) (2025-10-06)

### Bug Fixes

* Apply encoded uri login in all resourceName queries [DEV-5324] ([#741](https://github.com/cheqd/studio/issues/741)) ([1ebee17](https://github.com/cheqd/studio/commit/1ebee175c2611eae262bd6b266041f21b7d08bf2))

## [3.13.0-develop.8](https://github.com/cheqd/studio/compare/3.13.0-develop.7...3.13.0-develop.8) (2025-10-06)

### Bug Fixes

* dock issuance && swagger update ([#737](https://github.com/cheqd/studio/issues/737)) ([7c3650a](https://github.com/cheqd/studio/commit/7c3650a2047af96bc7dc6df7a131cbb435d41f00))
* parse only escaped JSON in list did ([#740](https://github.com/cheqd/studio/issues/740)) ([d013d3f](https://github.com/cheqd/studio/commit/d013d3f8eb6c374a25fab5108e42905b42fa4aa8))

## [3.13.0-develop.7](https://github.com/cheqd/studio/compare/3.13.0-develop.6...3.13.0-develop.7) (2025-09-29)

### Bug Fixes

* Fix vm type in export ([#736](https://github.com/cheqd/studio/issues/736)) ([0a8bbc1](https://github.com/cheqd/studio/commit/0a8bbc1a0aaf32ce2a92d46c7975f88d7f7f67b4))

## [3.13.0-develop.6](https://github.com/cheqd/studio/compare/3.13.0-develop.5...3.13.0-develop.6) (2025-09-29)

### Bug Fixes

* Fix multibase encoding in export ([#735](https://github.com/cheqd/studio/issues/735)) ([5001544](https://github.com/cheqd/studio/commit/50015440a1bfa447e05642fe088594a36613f876))

## [3.13.0-develop.5](https://github.com/cheqd/studio/compare/3.13.0-develop.4...3.13.0-develop.5) (2025-09-26)

### Features

* Include metadata as option in did/list ([#734](https://github.com/cheqd/studio/issues/734)) ([1287017](https://github.com/cheqd/studio/commit/12870171e46463b9093cb0ccd22b3ba996ce559a))

## [3.13.0-develop.4](https://github.com/cheqd/studio/compare/3.13.0-develop.3...3.13.0-develop.4) (2025-09-25)

### Features

* Auto import did if not found in provider [DEV-5294] ([#733](https://github.com/cheqd/studio/issues/733)) ([36c267d](https://github.com/cheqd/studio/commit/36c267ddcbc6b154d21a2164c347b8f5254678f5))

## [3.13.0-develop.3](https://github.com/cheqd/studio/compare/3.13.0-develop.2...3.13.0-develop.3) (2025-09-24)

### Features

* Add provider import did api ([#732](https://github.com/cheqd/studio/issues/732)) ([5e06156](https://github.com/cheqd/studio/commit/5e06156136b5bb77c4395411d5f036c09482d649))

### Bug Fixes

* UI bugs and default assertionMethod [DEV-5287] ([#731](https://github.com/cheqd/studio/issues/731)) ([a702c70](https://github.com/cheqd/studio/commit/a702c70067a1296508bf53a4137186a57aeaf9e4))

## [3.13.0-develop.2](https://github.com/cheqd/studio/compare/3.13.0-develop.1...3.13.0-develop.2) (2025-09-18)

### Features

* Init dock integration [DEV-5224] ([#729](https://github.com/cheqd/studio/issues/729)) ([fbdcddd](https://github.com/cheqd/studio/commit/fbdcddd8ba1bcf3051372cfa9900e8942baa766d))

## [3.13.0-develop.1](https://github.com/cheqd/studio/compare/3.12.1...3.13.0-develop.1) (2025-09-16)

### Features

* external provider support [DEV-5219] ([#725](https://github.com/cheqd/studio/issues/725)) ([3576af0](https://github.com/cheqd/studio/commit/3576af00639e194c942e8378a23790cf0df4bfdb))

## [3.12.1](https://github.com/cheqd/studio/compare/3.12.0...3.12.1) (2025-09-11)

### Bug Fixes

* Update did filtering in resources ([#728](https://github.com/cheqd/studio/issues/728)) ([8281b66](https://github.com/cheqd/studio/commit/8281b66fafdf704dd1f0893d4f377ec9bc114dc3))

## [3.12.1-develop.1](https://github.com/cheqd/studio/compare/3.12.0...3.12.1-develop.1) (2025-09-11)

### Bug Fixes

* Update did filtering in resources ([#728](https://github.com/cheqd/studio/issues/728)) ([8281b66](https://github.com/cheqd/studio/commit/8281b66fafdf704dd1f0893d4f377ec9bc114dc3))

## [3.12.0](https://github.com/cheqd/studio/compare/3.11.0...3.12.0) (2025-08-21)

### Features

* Add accreditations/list api ([#718](https://github.com/cheqd/studio/issues/718)) ([0f0ddea](https://github.com/cheqd/studio/commit/0f0ddeab74680fa161f302f7e2239eb2bf729a61))

### Bug Fixes

* error codes ([#719](https://github.com/cheqd/studio/issues/719)) ([905567a](https://github.com/cheqd/studio/commit/905567a5da3efbaf3f7210c8630ea0dc59571719))

## [3.12.0-develop.2](https://github.com/cheqd/studio/compare/3.12.0-develop.1...3.12.0-develop.2) (2025-08-21)

### Bug Fixes

* error codes ([#719](https://github.com/cheqd/studio/issues/719)) ([905567a](https://github.com/cheqd/studio/commit/905567a5da3efbaf3f7210c8630ea0dc59571719))

## [3.12.0-develop.1](https://github.com/cheqd/studio/compare/3.11.0...3.12.0-develop.1) (2025-08-21)

### Features

* Add accreditations/list api ([#718](https://github.com/cheqd/studio/issues/718)) ([0f0ddea](https://github.com/cheqd/studio/commit/0f0ddeab74680fa161f302f7e2239eb2bf729a61))

## [3.11.0](https://github.com/cheqd/studio/compare/3.10.0...3.11.0) (2025-08-13)

### Features

* Add apis to support analytics in portal ([#711](https://github.com/cheqd/studio/issues/711)) ([21e7a6e](https://github.com/cheqd/studio/commit/21e7a6e7b1532f590624705b00a916e56fc1abb2))

## [3.11.0-develop.1](https://github.com/cheqd/studio/compare/3.10.0...3.11.0-develop.1) (2025-08-13)

### Features

* Add apis to support analytics in portal ([#711](https://github.com/cheqd/studio/issues/711)) ([21e7a6e](https://github.com/cheqd/studio/commit/21e7a6e7b1532f590624705b00a916e56fc1abb2))

## [3.9.0-develop.3](https://github.com/cheqd/studio/compare/3.9.0-develop.2...3.9.0-develop.3) (2025-08-13)

### Features

* Add apis to support analytics in portal ([#711](https://github.com/cheqd/studio/issues/711)) ([21e7a6e](https://github.com/cheqd/studio/commit/21e7a6e7b1532f590624705b00a916e56fc1abb2))

## [3.10.0](https://github.com/cheqd/studio/compare/3.9.0...3.10.0) (2025-08-12)

### Features

* Include user scopes in idToken strategy ([#710](https://github.com/cheqd/studio/issues/710)) ([b7bf5bc](https://github.com/cheqd/studio/commit/b7bf5bceec6e4c8ba98675e87befa7e90921e531))

### Bug Fixes

* Updated https endpoint ([#715](https://github.com/cheqd/studio/issues/715)) ([9ce2916](https://github.com/cheqd/studio/commit/9ce291646dea8fb960585aa3fd0f6249586de0ba))

## [3.9.0](https://github.com/cheqd/studio/compare/3.8.1...3.9.0) (2025-08-12)

### Features

* Update swagger-api.json ([#714](https://github.com/cheqd/studio/issues/714)) ([83fe8fd](https://github.com/cheqd/studio/commit/83fe8fdc00d741c54bd686c80fbcc909621f0c28))

## [3.9.0-develop.2](https://github.com/cheqd/studio/compare/3.9.0-develop.1...3.9.0-develop.2) (2025-08-12)

### Bug Fixes

* Updated https endpoint ([#715](https://github.com/cheqd/studio/issues/715)) ([9ce2916](https://github.com/cheqd/studio/commit/9ce291646dea8fb960585aa3fd0f6249586de0ba))

## [3.9.0-develop.1](https://github.com/cheqd/studio/compare/3.8.1...3.9.0-develop.1) (2025-08-06)

### Features

* Include user scopes in idToken strategy ([#710](https://github.com/cheqd/studio/issues/710)) ([b7bf5bc](https://github.com/cheqd/studio/commit/b7bf5bceec6e4c8ba98675e87befa7e90921e531))

## [3.8.1](https://github.com/cheqd/studio/compare/3.8.0...3.8.1) (2025-07-30)

### Bug Fixes

* Align accreditation policy to attest ([7c2bb1a](https://github.com/cheqd/studio/commit/7c2bb1ab0dd1d0d31665b30edb7b6d7875f2d13f))

## [3.8.1-develop.1](https://github.com/cheqd/studio/compare/3.8.0...3.8.1-develop.1) (2025-07-30)

### Bug Fixes

* Align accreditation policy to attest ([7c2bb1a](https://github.com/cheqd/studio/commit/7c2bb1ab0dd1d0d31665b30edb7b6d7875f2d13f))

## [3.8.0](https://github.com/cheqd/studio/compare/3.7.0...3.8.0) (2025-07-30)

### Features

* Support for Bitstring status list [DEV-5084] [DEV-5085] ([#703](https://github.com/cheqd/studio/issues/703)) ([665a895](https://github.com/cheqd/studio/commit/665a895155c9aec3b12ef930f2e95a367ef58fb6)), closes [#706](https://github.com/cheqd/studio/issues/706)

## [3.8.0-develop.1](https://github.com/cheqd/studio/compare/3.7.0...3.8.0-develop.1) (2025-07-29)

### Features

* Support for Bitstring status list [DEV-5084] [DEV-5085] ([#703](https://github.com/cheqd/studio/issues/703)) ([665a895](https://github.com/cheqd/studio/commit/665a895155c9aec3b12ef930f2e95a367ef58fb6)), closes [#706](https://github.com/cheqd/studio/issues/706)

## [3.7.0](https://github.com/cheqd/studio/compare/3.6.9...3.7.0) (2025-07-22)

### Features

* Rename Authorisation to Authorization && Reinstate tests ([#704](https://github.com/cheqd/studio/issues/704)) ([f3873d7](https://github.com/cheqd/studio/commit/f3873d7784796ab99518be89ea659875c451a757))

### Bug Fixes

* Allow null values for resource version IDs ([#697](https://github.com/cheqd/studio/issues/697)) ([3ef53aa](https://github.com/cheqd/studio/commit/3ef53aa987ab7c1ada187b62df8d675369b6bb13))
* Allow tracking operations without resources [DEV-5109] ([#698](https://github.com/cheqd/studio/issues/698)) ([d98c4bc](https://github.com/cheqd/studio/commit/d98c4bc7149af0008d773605c3e54924ac152b75))

## [3.7.0-develop.1](https://github.com/cheqd/studio/compare/3.6.10-develop.2...3.7.0-develop.1) (2025-07-14)

### Features

* Rename Authorisation to Authorization && Reinstate tests ([#704](https://github.com/cheqd/studio/issues/704)) ([f3873d7](https://github.com/cheqd/studio/commit/f3873d7784796ab99518be89ea659875c451a757))

## [3.6.10-develop.2](https://github.com/cheqd/studio/compare/3.6.10-develop.1...3.6.10-develop.2) (2025-07-01)

## [3.6.10-develop.1](https://github.com/cheqd/studio/compare/3.6.9...3.6.10-develop.1) (2025-06-20)

### Bug Fixes

* Allow null values for resource version IDs ([#697](https://github.com/cheqd/studio/issues/697)) ([3ef53aa](https://github.com/cheqd/studio/commit/3ef53aa987ab7c1ada187b62df8d675369b6bb13))
* Allow tracking operations without resources [DEV-5109] ([#698](https://github.com/cheqd/studio/issues/698)) ([d98c4bc](https://github.com/cheqd/studio/commit/d98c4bc7149af0008d773605c3e54924ac152b75))

## [3.6.9](https://github.com/cheqd/studio/compare/3.6.8...3.6.9) (2025-05-15)

### Bug Fixes

* Fix function calls in bootstrap ([5f81a86](https://github.com/cheqd/studio/commit/5f81a86210d594736965ac63f3d84e530f3bae9b))
* Handle DID create options ([#684](https://github.com/cheqd/studio/issues/684)) ([5492d00](https://github.com/cheqd/studio/commit/5492d00199650a0ead018680322d91f4feedf18b))

### Performance Improvements

* Parallelize operations where possible ([#685](https://github.com/cheqd/studio/issues/685)) ([15cf9ca](https://github.com/cheqd/studio/commit/15cf9ca84db0083589620ffa7ac1e5e3ddaca543))

## [3.6.9-develop.3](https://github.com/cheqd/studio/compare/3.6.9-develop.2...3.6.9-develop.3) (2025-05-14)

### Performance Improvements

* Parallelize operations where possible ([#685](https://github.com/cheqd/studio/issues/685)) ([15cf9ca](https://github.com/cheqd/studio/commit/15cf9ca84db0083589620ffa7ac1e5e3ddaca543))

## [3.6.9-develop.2](https://github.com/cheqd/studio/compare/3.6.9-develop.1...3.6.9-develop.2) (2025-05-14)

### Bug Fixes

* Handle DID create options ([#684](https://github.com/cheqd/studio/issues/684)) ([5492d00](https://github.com/cheqd/studio/commit/5492d00199650a0ead018680322d91f4feedf18b))

## [3.6.9-develop.1](https://github.com/cheqd/studio/compare/3.6.8...3.6.9-develop.1) (2025-05-14)

### Bug Fixes

* Fix function calls in bootstrap ([5f81a86](https://github.com/cheqd/studio/commit/5f81a86210d594736965ac63f3d84e530f3bae9b))

## [3.6.8](https://github.com/cheqd/studio/compare/3.6.7...3.6.8) (2025-05-13)

### Bug Fixes

* Added missing relations ([25d1242](https://github.com/cheqd/studio/commit/25d1242718c988dbe797353d1ab24968c1509045))
* Perform join in user entity ([#680](https://github.com/cheqd/studio/issues/680)) ([ba8d7a8](https://github.com/cheqd/studio/commit/ba8d7a833b57f969e4c7cf5d50be4ff35168817a))
* Resolve testnet token delegation issues ([#678](https://github.com/cheqd/studio/issues/678)) ([1e44bf2](https://github.com/cheqd/studio/commit/1e44bf2970c193e0b438205016bb6a141f98276d))

### Performance Improvements

* Improve lookup for DIDs ([#681](https://github.com/cheqd/studio/issues/681)) ([6fbd014](https://github.com/cheqd/studio/commit/6fbd014c3b1e2059e9b2becf78fb7f6d94affbfc))
* Perform join operations when necessary [DEV-4993] ([#676](https://github.com/cheqd/studio/issues/676)) ([20afe19](https://github.com/cheqd/studio/commit/20afe198631e71b2d7cec63127abd3b6c8c34d28)), closes [#677](https://github.com/cheqd/studio/issues/677)

## [3.6.8-develop.4](https://github.com/cheqd/studio/compare/3.6.8-develop.3...3.6.8-develop.4) (2025-05-13)

### Performance Improvements

* Improve lookup for DIDs ([#681](https://github.com/cheqd/studio/issues/681)) ([6fbd014](https://github.com/cheqd/studio/commit/6fbd014c3b1e2059e9b2becf78fb7f6d94affbfc))

## [3.6.8-develop.3](https://github.com/cheqd/studio/compare/3.6.8-develop.2...3.6.8-develop.3) (2025-05-13)

### Bug Fixes

* Perform join in user entity ([#680](https://github.com/cheqd/studio/issues/680)) ([ba8d7a8](https://github.com/cheqd/studio/commit/ba8d7a833b57f969e4c7cf5d50be4ff35168817a))

## [3.6.8-develop.2](https://github.com/cheqd/studio/compare/3.6.8-develop.1...3.6.8-develop.2) (2025-05-12)

### Bug Fixes

* Added missing relations ([25d1242](https://github.com/cheqd/studio/commit/25d1242718c988dbe797353d1ab24968c1509045))

### Performance Improvements

* Perform join operations when necessary [DEV-4993] ([#676](https://github.com/cheqd/studio/issues/676)) ([20afe19](https://github.com/cheqd/studio/commit/20afe198631e71b2d7cec63127abd3b6c8c34d28)), closes [#677](https://github.com/cheqd/studio/issues/677)

## [3.6.8-develop.1](https://github.com/cheqd/studio/compare/3.6.7...3.6.8-develop.1) (2025-05-09)

### Bug Fixes

* Resolve testnet token delegation issues ([#678](https://github.com/cheqd/studio/issues/678)) ([1e44bf2](https://github.com/cheqd/studio/commit/1e44bf2970c193e0b438205016bb6a141f98276d))

## [3.6.7](https://github.com/cheqd/studio/compare/3.6.6...3.6.7) (2025-05-09)

### Bug Fixes

* Fix faucet request ([#675](https://github.com/cheqd/studio/issues/675)) ([8b66022](https://github.com/cheqd/studio/commit/8b660221c3987c54667654b7d8a44c1e3653d1a5))

## [3.6.7-develop.1](https://github.com/cheqd/studio/compare/3.6.6...3.6.7-develop.1) (2025-05-09)

### Bug Fixes

* Fix faucet request ([#675](https://github.com/cheqd/studio/issues/675)) ([8b66022](https://github.com/cheqd/studio/commit/8b660221c3987c54667654b7d8a44c1e3653d1a5))

## [3.6.6](https://github.com/cheqd/studio/compare/3.6.5...3.6.6) (2025-05-08)

### Performance Improvements

* Improve customer account query [DEV-4965] ([#673](https://github.com/cheqd/studio/issues/673)) ([25e9ed3](https://github.com/cheqd/studio/commit/25e9ed30bc185ecd0789b1ac164e521de5bc8fca)), closes [#674](https://github.com/cheqd/studio/issues/674)

## [3.6.6-develop.1](https://github.com/cheqd/studio/compare/3.6.5...3.6.6-develop.1) (2025-05-07)

### Performance Improvements

* Improve customer account query [DEV-4965] ([#673](https://github.com/cheqd/studio/issues/673)) ([25e9ed3](https://github.com/cheqd/studio/commit/25e9ed30bc185ecd0789b1ac164e521de5bc8fca)), closes [#674](https://github.com/cheqd/studio/issues/674)

## [3.6.5](https://github.com/cheqd/studio/compare/3.6.4...3.6.5) (2025-05-02)

### Bug Fixes

* Add missing stripe env vars in docker ([#670](https://github.com/cheqd/studio/issues/670)) ([9f65add](https://github.com/cheqd/studio/commit/9f65add8e8d4c5447409ec73bf9d2cdc9b3abb8d))
* Role assignment in Logto [DEV-4953] ([#669](https://github.com/cheqd/studio/issues/669)) ([ef5b6bf](https://github.com/cheqd/studio/commit/ef5b6bf2b6f01ecea0622c288db613cdac074391))

## [3.6.4-develop.3](https://github.com/cheqd/studio/compare/3.6.4-develop.2...3.6.4-develop.3) (2025-05-02)

### Bug Fixes

* Add missing stripe env vars in docker ([#670](https://github.com/cheqd/studio/issues/670)) ([9f65add](https://github.com/cheqd/studio/commit/9f65add8e8d4c5447409ec73bf9d2cdc9b3abb8d))

## [3.6.4-develop.2](https://github.com/cheqd/studio/compare/3.6.4-develop.1...3.6.4-develop.2) (2025-05-02)

### Bug Fixes

* Role assignment in Logto [DEV-4953] ([#669](https://github.com/cheqd/studio/issues/669)) ([ef5b6bf](https://github.com/cheqd/studio/commit/ef5b6bf2b6f01ecea0622c288db613cdac074391))

## [3.6.4](https://github.com/cheqd/studio/compare/3.6.3...3.6.4) (2025-04-14)

### Bug Fixes

* presentation create validator ([#663](https://github.com/cheqd/studio/issues/663)) ([1bc7ff9](https://github.com/cheqd/studio/commit/1bc7ff94f0ac5faf4c8018ac21cbef03b8e9e2c3)), closes [#658](https://github.com/cheqd/studio/issues/658)

## [3.6.4-develop.1](https://github.com/cheqd/studio/compare/3.6.3...3.6.4-develop.1) (2025-04-10)

### Bug Fixes

* presentation create validator ([#663](https://github.com/cheqd/studio/issues/663)) ([1bc7ff9](https://github.com/cheqd/studio/commit/1bc7ff94f0ac5faf4c8018ac21cbef03b8e9e2c3)), closes [#658](https://github.com/cheqd/studio/issues/658)

## [3.6.3](https://github.com/cheqd/studio/compare/3.6.2...3.6.3) (2025-03-25)

## [3.6.3-develop.1](https://github.com/cheqd/studio/compare/3.6.2...3.6.3-develop.1) (2025-03-24)

## [3.6.2](https://github.com/cheqd/studio/compare/3.6.1...3.6.2) (2025-03-21)

### Bug Fixes

* Changes for resolver updates [DEV-4772] ([#643](https://github.com/cheqd/studio/issues/643)) ([e97e909](https://github.com/cheqd/studio/commit/e97e909dd0e573ae5075371f22d67216fa3f252a))

## [3.6.2-develop.2](https://github.com/cheqd/studio/compare/3.6.2-develop.1...3.6.2-develop.2) (2025-03-21)

### Bug Fixes

* Changes for resolver updates [DEV-4772] ([#643](https://github.com/cheqd/studio/issues/643)) ([e97e909](https://github.com/cheqd/studio/commit/e97e909dd0e573ae5075371f22d67216fa3f252a))

## [3.6.2-develop.1](https://github.com/cheqd/studio/compare/3.6.1...3.6.2-develop.1) (2025-01-22)

## [3.6.1](https://github.com/cheqd/studio/compare/3.6.0...3.6.1) (2024-12-05)

## [3.6.1-develop.2](https://github.com/cheqd/studio/compare/3.6.1-develop.1...3.6.1-develop.2) (2024-12-05)

## [3.6.1-develop.1](https://github.com/cheqd/studio/compare/3.6.0...3.6.1-develop.1) (2024-12-05)

## [3.6.0](https://github.com/cheqd/studio/compare/3.5.0...3.6.0) (2024-11-21)

### Features

* Start trial on signup - [DEV-4560] ([#622](https://github.com/cheqd/studio/issues/622)) ([47b8df5](https://github.com/cheqd/studio/commit/47b8df5e214158215298b05b95023b10202bd156))

## [3.6.0-develop.1](https://github.com/cheqd/studio/compare/3.5.0...3.6.0-develop.1) (2024-11-08)

### Features

* Start trial on signup - [DEV-4560] ([#622](https://github.com/cheqd/studio/issues/622)) ([47b8df5](https://github.com/cheqd/studio/commit/47b8df5e214158215298b05b95023b10202bd156))

## [3.5.0](https://github.com/cheqd/studio/compare/3.4.0...3.5.0) (2024-11-06)

### Features

* Configure free trial without payment details [DEV-4455] ([#613](https://github.com/cheqd/studio/issues/613)) ([f018051](https://github.com/cheqd/studio/commit/f01805175479d111952a2e9c047880a873b2993e))

### Bug Fixes

* jsonLd tests & trust registry improvments [DEV-4432] ([#612](https://github.com/cheqd/studio/issues/612)) ([e61d3f8](https://github.com/cheqd/studio/commit/e61d3f8e83f2103796675264db181a66feb3007d))

## [3.5.0-develop.2](https://github.com/cheqd/studio/compare/3.5.0-develop.1...3.5.0-develop.2) (2024-10-29)

### Bug Fixes

* jsonLd tests & trust registry improvments [DEV-4432] ([#612](https://github.com/cheqd/studio/issues/612)) ([e61d3f8](https://github.com/cheqd/studio/commit/e61d3f8e83f2103796675264db181a66feb3007d))

## [3.5.0-develop.1](https://github.com/cheqd/studio/compare/3.4.0...3.5.0-develop.1) (2024-10-25)

### Features

* Configure free trial without payment details [DEV-4455] ([#613](https://github.com/cheqd/studio/issues/613)) ([f018051](https://github.com/cheqd/studio/commit/f01805175479d111952a2e9c047880a873b2993e))

## [3.4.0](https://github.com/cheqd/studio/compare/3.3.0...3.4.0) (2024-10-11)

### Features

* Add trust-registry revocation apis [DEV-4437] ([#604](https://github.com/cheqd/studio/issues/604)) ([e409321](https://github.com/cheqd/studio/commit/e4093216fee5d48838c63437650222a1bdc28358))
* Support DID accreditations [DEV-4415] ([#601](https://github.com/cheqd/studio/issues/601)) ([7447516](https://github.com/cheqd/studio/commit/744751613ba8c2e859be6601346c31b17df976c2))
* Update accreditation verifyResult [DEV-4436] ([#605](https://github.com/cheqd/studio/issues/605)) ([ee879c8](https://github.com/cheqd/studio/commit/ee879c81666677443fe65f5c3c0acf2d8ee88668))

## [3.4.0-develop.3](https://github.com/cheqd/studio/compare/3.4.0-develop.2...3.4.0-develop.3) (2024-10-11)

### Features

* Update accreditation verifyResult [DEV-4436] ([#605](https://github.com/cheqd/studio/issues/605)) ([ee879c8](https://github.com/cheqd/studio/commit/ee879c81666677443fe65f5c3c0acf2d8ee88668))

## [3.4.0-develop.2](https://github.com/cheqd/studio/compare/3.4.0-develop.1...3.4.0-develop.2) (2024-10-10)

### Features

* Add trust-registry revocation apis [DEV-4437] ([#604](https://github.com/cheqd/studio/issues/604)) ([e409321](https://github.com/cheqd/studio/commit/e4093216fee5d48838c63437650222a1bdc28358))

## [3.4.0-develop.1](https://github.com/cheqd/studio/compare/3.3.0...3.4.0-develop.1) (2024-10-07)

### Features

* Support DID accreditations [DEV-4415] ([#601](https://github.com/cheqd/studio/issues/601)) ([7447516](https://github.com/cheqd/studio/commit/744751613ba8c2e859be6601346c31b17df976c2))

## [3.3.0](https://github.com/cheqd/studio/compare/3.2.0...3.3.0) (2024-09-10)

### Features

* Allow additional data in credential request [DEV-4257] ([#572](https://github.com/cheqd/studio/issues/572)) ([35dc34b](https://github.com/cheqd/studio/commit/35dc34bce3db82129d4da8fa4f54de93781cc8a8))
* Support all signature suites in jsonld [DEV-4346] ([#587](https://github.com/cheqd/studio/issues/587)) ([60581f6](https://github.com/cheqd/studio/commit/60581f6614f70ea660311d0e25a6f961588b07ba))
* Update credential issue schema ([c3f9e68](https://github.com/cheqd/studio/commit/c3f9e68162025bf6e7ed8c11087e8b86b7897997))

### Bug Fixes

* Fix customer creation workflow [DEV-4287] ([#574](https://github.com/cheqd/studio/issues/574)) ([6e1ca72](https://github.com/cheqd/studio/commit/6e1ca728a820d1bba8c870c60e849f96c0685d8e))
* Fix error handling in webhook ([#590](https://github.com/cheqd/studio/issues/590)) ([5ede2ff](https://github.com/cheqd/studio/commit/5ede2ff6a2f2e85dc2e5c06347fbec7c51eca61b))

### Performance Improvements

* Parallelize non ledger operation tests ([#568](https://github.com/cheqd/studio/issues/568)) ([4d3ad9d](https://github.com/cheqd/studio/commit/4d3ad9db7614caf6143ce78380d0386c8ee23964))

## [3.3.0-develop.6](https://github.com/cheqd/studio/compare/3.3.0-develop.5...3.3.0-develop.6) (2024-09-10)

### Bug Fixes

* Fix error handling in webhook ([#590](https://github.com/cheqd/studio/issues/590)) ([5ede2ff](https://github.com/cheqd/studio/commit/5ede2ff6a2f2e85dc2e5c06347fbec7c51eca61b))

## [3.3.0-develop.5](https://github.com/cheqd/studio/compare/3.3.0-develop.4...3.3.0-develop.5) (2024-09-06)

### Bug Fixes

* Fix customer creation workflow [DEV-4287] ([#574](https://github.com/cheqd/studio/issues/574)) ([6e1ca72](https://github.com/cheqd/studio/commit/6e1ca728a820d1bba8c870c60e849f96c0685d8e))

## [3.3.0-develop.4](https://github.com/cheqd/studio/compare/3.3.0-develop.3...3.3.0-develop.4) (2024-09-02)

### Features

* Support all signature suites in jsonld [DEV-4346] ([#587](https://github.com/cheqd/studio/issues/587)) ([60581f6](https://github.com/cheqd/studio/commit/60581f6614f70ea660311d0e25a6f961588b07ba))

## [3.3.0-develop.3](https://github.com/cheqd/studio/compare/3.3.0-develop.2...3.3.0-develop.3) (2024-08-28)

## [3.3.0-develop.2](https://github.com/cheqd/studio/compare/3.3.0-develop.1...3.3.0-develop.2) (2024-08-23)

### Features

* Update credential issue schema ([c3f9e68](https://github.com/cheqd/studio/commit/c3f9e68162025bf6e7ed8c11087e8b86b7897997))

## [3.3.0-develop.1](https://github.com/cheqd/studio/compare/3.2.1-develop.2...3.3.0-develop.1) (2024-08-23)

### Features

* Allow additional data in credential request [DEV-4257] ([#572](https://github.com/cheqd/studio/issues/572)) ([35dc34b](https://github.com/cheqd/studio/commit/35dc34bce3db82129d4da8fa4f54de93781cc8a8))

## [3.2.1-develop.2](https://github.com/cheqd/studio/compare/3.2.1-develop.1...3.2.1-develop.2) (2024-08-20)

## [3.2.1-develop.1](https://github.com/cheqd/studio/compare/3.2.0...3.2.1-develop.1) (2024-08-07)


### Performance Improvements

* Parallelize non ledger operation tests ([#568](https://github.com/cheqd/studio/issues/568)) ([4d3ad9d](https://github.com/cheqd/studio/commit/4d3ad9db7614caf6143ce78380d0386c8ee23964))

## [3.2.0](https://github.com/cheqd/studio/compare/3.1.0...3.2.0) (2024-08-06)


### Features

* Provision mainnet account for customers on account bootstrap [DEV-4203] ([#567](https://github.com/cheqd/studio/issues/567)) ([3ad0955](https://github.com/cheqd/studio/commit/3ad0955f5d7e33083a790045319ffae11630da4e))

## [3.2.0-develop.1](https://github.com/cheqd/studio/compare/3.1.0...3.2.0-develop.1) (2024-08-06)


### Features

* Provision mainnet account for customers on account bootstrap [DEV-4203] ([#567](https://github.com/cheqd/studio/issues/567)) ([3ad0955](https://github.com/cheqd/studio/commit/3ad0955f5d7e33083a790045319ffae11630da4e))

## [3.1.0](https://github.com/cheqd/studio/compare/3.0.0...3.1.0) (2024-08-05)


### Features

* Switch logto role assignment to subscription webhook [DEV-4164] ([#565](https://github.com/cheqd/studio/issues/565)) ([0b93908](https://github.com/cheqd/studio/commit/0b9390865b0d684584c81853832eee5c62d9e4f2))
* Synchronising stripe and studio API state - [DEV-4157] ([#561](https://github.com/cheqd/studio/issues/561)) ([f338db7](https://github.com/cheqd/studio/commit/f338db72f02daeaec88a3c8263f0586ba5dbce5d))


### Bug Fixes

* Return proper response on auth setup [DEV-4146] ([#560](https://github.com/cheqd/studio/issues/560)) ([690d854](https://github.com/cheqd/studio/commit/690d85472cbf44e8abfcc192e51cc7fb0e6354bd))
* trigger stripe account creation on sign-in ([#559](https://github.com/cheqd/studio/issues/559)) ([d2fec93](https://github.com/cheqd/studio/commit/d2fec9342a260b6bd36f1af87c112f030dbaeb15))
* Use `admin:subscription:get` auth guard for Stripe checkout session ([#564](https://github.com/cheqd/studio/issues/564)) ([fc631e4](https://github.com/cheqd/studio/commit/fc631e42172bcdac6dbe50f1cfa3092f73ca8802))

## [3.1.0-develop.3](https://github.com/cheqd/studio/compare/3.1.0-develop.2...3.1.0-develop.3) (2024-08-02)


### Features

* Switch logto role assignment to subscription webhook [DEV-4164] ([#565](https://github.com/cheqd/studio/issues/565)) ([0b93908](https://github.com/cheqd/studio/commit/0b9390865b0d684584c81853832eee5c62d9e4f2))

## [3.1.0-develop.2](https://github.com/cheqd/studio/compare/3.1.0-develop.1...3.1.0-develop.2) (2024-07-31)


### Bug Fixes

* Use `admin:subscription:get` auth guard for Stripe checkout session ([#564](https://github.com/cheqd/studio/issues/564)) ([fc631e4](https://github.com/cheqd/studio/commit/fc631e42172bcdac6dbe50f1cfa3092f73ca8802))

## [3.1.0-develop.1](https://github.com/cheqd/studio/compare/3.0.1-develop.2...3.1.0-develop.1) (2024-07-31)


### Features

* Synchronising stripe and studio API state - [DEV-4157] ([#561](https://github.com/cheqd/studio/issues/561)) ([f338db7](https://github.com/cheqd/studio/commit/f338db72f02daeaec88a3c8263f0586ba5dbce5d))

## [3.0.1-develop.2](https://github.com/cheqd/studio/compare/3.0.1-develop.1...3.0.1-develop.2) (2024-07-24)


### Bug Fixes

* trigger stripe account creation on sign-in ([#559](https://github.com/cheqd/studio/issues/559)) ([d2fec93](https://github.com/cheqd/studio/commit/d2fec9342a260b6bd36f1af87c112f030dbaeb15))

## [3.0.1-develop.1](https://github.com/cheqd/studio/compare/3.0.0...3.0.1-develop.1) (2024-07-24)


### Bug Fixes

* Return proper response on auth setup [DEV-4146] ([#560](https://github.com/cheqd/studio/issues/560)) ([690d854](https://github.com/cheqd/studio/commit/690d85472cbf44e8abfcc192e51cc7fb0e6354bd))

## [3.0.0](https://github.com/cheqd/studio/compare/2.21.0...3.0.0) (2024-07-15)


### ⚠ BREAKING CHANGES

* Change npm package name [DEV-4066] (#558)

### Features

* Change npm package name [DEV-4066] ([#558](https://github.com/cheqd/studio/issues/558)) ([5c032f5](https://github.com/cheqd/studio/commit/5c032f554bbf6f8d8b8d8b634e58f49d79ce9155)), closes [#549](https://github.com/cheqd/studio/issues/549) [#550](https://github.com/cheqd/studio/issues/550) [#553](https://github.com/cheqd/studio/issues/553) [#543](https://github.com/cheqd/studio/issues/543) [#545](https://github.com/cheqd/studio/issues/545) [#554](https://github.com/cheqd/studio/issues/554) [#548](https://github.com/cheqd/studio/issues/548) [#547](https://github.com/cheqd/studio/issues/547)


### Bug Fixes

* switch to x-api-key header authentication [DEV-4062] ([#556](https://github.com/cheqd/studio/issues/556)) ([01e6ab8](https://github.com/cheqd/studio/commit/01e6ab832c1084013842c031a5fa2e64c96298f0)), closes [#557](https://github.com/cheqd/studio/issues/557)

## [3.0.0-develop.2](https://github.com/cheqd/studio/compare/3.0.0-develop.1...3.0.0-develop.2) (2024-07-08)


### Bug Fixes

* switch to x-api-key header authentication [DEV-4062] ([#556](https://github.com/cheqd/studio/issues/556)) ([01e6ab8](https://github.com/cheqd/studio/commit/01e6ab832c1084013842c031a5fa2e64c96298f0)), closes [#557](https://github.com/cheqd/studio/issues/557)

## [3.0.0-develop.1](https://github.com/cheqd/studio/compare/2.21.0-develop.3...3.0.0-develop.1) (2024-07-05)


### ⚠ BREAKING CHANGES

* Change npm package name [DEV-4066] (#558)

### Features

* Change npm package name [DEV-4066] ([#558](https://github.com/cheqd/studio/issues/558)) ([5c032f5](https://github.com/cheqd/studio/commit/5c032f554bbf6f8d8b8d8b634e58f49d79ce9155)), closes [#549](https://github.com/cheqd/studio/issues/549) [#550](https://github.com/cheqd/studio/issues/550) [#553](https://github.com/cheqd/studio/issues/553) [#543](https://github.com/cheqd/studio/issues/543) [#545](https://github.com/cheqd/studio/issues/545) [#554](https://github.com/cheqd/studio/issues/554) [#548](https://github.com/cheqd/studio/issues/548) [#547](https://github.com/cheqd/studio/issues/547)

## [2.21.0](https://github.com/cheqd/studio/compare/2.20.2...2.21.0) (2024-07-03)


### Features

* Add a basic form for pagination for Stripe Product list endpoint ([#549](https://github.com/cheqd/studio/issues/549)) ([e8439e5](https://github.com/cheqd/studio/commit/e8439e5748b48ba1db8f515dc7717345d6dc1073))
* cheqd Studio rebranding [DEV-4010] ([#550](https://github.com/cheqd/studio/issues/550)) ([bb58b44](https://github.com/cheqd/studio/commit/bb58b44a3967a35f79c175ff5c5dcc3980fcfbc8))


### Bug Fixes

* Fix test payloads ([#553](https://github.com/cheqd/studio/issues/553)) ([78b4b84](https://github.com/cheqd/studio/commit/78b4b84d212804d6287991c4ce57e245bea19192))
* Incorrect customer/Stripe details stored in DB [DEV-4005] ([#543](https://github.com/cheqd/studio/issues/543)) ([e6dd226](https://github.com/cheqd/studio/commit/e6dd22636d296a4b4917c7300c379f54bbb5c118))
* Manage user plan intents [DEV-4024] ([#545](https://github.com/cheqd/studio/issues/545)) ([4563b83](https://github.com/cheqd/studio/commit/4563b83b0515be273bb80944f37d8629286eb530))
* Product list (Stripe) OpenAPI schema ([#554](https://github.com/cheqd/studio/issues/554)) ([81ff8ce](https://github.com/cheqd/studio/commit/81ff8ce5b1a193e89cf6a436300726bdcefc8e05))
* Stripe account submitter [DEV-4042] ([#548](https://github.com/cheqd/studio/issues/548)) ([198c9da](https://github.com/cheqd/studio/commit/198c9da3c77a776bc135182cd2d9e581a8fc5064))
* subscription update request body schema ([#547](https://github.com/cheqd/studio/issues/547)) ([c0a8879](https://github.com/cheqd/studio/commit/c0a8879c917887925e7f1d04b88e48fabc3ebd87))

## [2.21.0-develop.3](https://github.com/cheqd/studio/compare/2.21.0-develop.2...2.21.0-develop.3) (2024-07-02)


### Features

* cheqd Studio rebranding [DEV-4010] ([#550](https://github.com/cheqd/studio/issues/550)) ([bb58b44](https://github.com/cheqd/studio/commit/bb58b44a3967a35f79c175ff5c5dcc3980fcfbc8))

## [2.21.0-develop.2](https://github.com/cheqd/credential-service/compare/2.21.0-develop.1...2.21.0-develop.2) (2024-07-02)


### Bug Fixes

* Product list (Stripe) OpenAPI schema ([#554](https://github.com/cheqd/credential-service/issues/554)) ([81ff8ce](https://github.com/cheqd/credential-service/commit/81ff8ce5b1a193e89cf6a436300726bdcefc8e05))

## [2.21.0-develop.1](https://github.com/cheqd/credential-service/compare/2.20.3-develop.4...2.21.0-develop.1) (2024-07-01)


### Features

* Add a basic form for pagination for Stripe Product list endpoint ([#549](https://github.com/cheqd/credential-service/issues/549)) ([e8439e5](https://github.com/cheqd/credential-service/commit/e8439e5748b48ba1db8f515dc7717345d6dc1073))

## [2.20.3-develop.4](https://github.com/cheqd/credential-service/compare/2.20.3-develop.3...2.20.3-develop.4) (2024-07-01)


### Bug Fixes

* Fix test payloads ([#553](https://github.com/cheqd/credential-service/issues/553)) ([78b4b84](https://github.com/cheqd/credential-service/commit/78b4b84d212804d6287991c4ce57e245bea19192))
* Stripe account submitter [DEV-4042] ([#548](https://github.com/cheqd/credential-service/issues/548)) ([198c9da](https://github.com/cheqd/credential-service/commit/198c9da3c77a776bc135182cd2d9e581a8fc5064))

## [2.20.3-develop.3](https://github.com/cheqd/credential-service/compare/2.20.3-develop.2...2.20.3-develop.3) (2024-06-24)


### Bug Fixes

* subscription update request body schema ([#547](https://github.com/cheqd/studio/issues/547)) ([c0a8879](https://github.com/cheqd/studio/commit/c0a8879c917887925e7f1d04b88e48fabc3ebd87))

## [2.20.3-develop.2](https://github.com/cheqd/studio/compare/2.20.3-develop.1...2.20.3-develop.2) (2024-06-21)


### Bug Fixes

* Manage user plan intents [DEV-4024] ([#545](https://github.com/cheqd/studio/issues/545)) ([4563b83](https://github.com/cheqd/studio/commit/4563b83b0515be273bb80944f37d8629286eb530))

## [2.20.3-develop.1](https://github.com/cheqd/studio/compare/2.20.2...2.20.3-develop.1) (2024-06-19)


### Bug Fixes

* Incorrect customer/Stripe details stored in DB [DEV-4005] ([#543](https://github.com/cheqd/studio/issues/543)) ([e6dd226](https://github.com/cheqd/studio/commit/e6dd22636d296a4b4917c7300c379f54bbb5c118))

## [2.20.2](https://github.com/cheqd/studio/compare/2.20.1...2.20.2) (2024-05-20)


### Bug Fixes

* Fix unauthorized api for logged in user [DEV-3870] ([#534](https://github.com/cheqd/studio/issues/534)) ([dc0fc8a](https://github.com/cheqd/studio/commit/dc0fc8abf98caf235387e4e6ce2977cc1b9d87c1))

## [2.20.2-develop.1](https://github.com/cheqd/studio/compare/2.20.1...2.20.2-develop.1) (2024-04-29)


### Bug Fixes

* Fix unauthorized api for logged in user [DEV-3870] ([#534](https://github.com/cheqd/studio/issues/534)) ([dc0fc8a](https://github.com/cheqd/studio/commit/dc0fc8abf98caf235387e4e6ce2977cc1b9d87c1))

## [2.20.1](https://github.com/cheqd/studio/compare/2.20.0...2.20.1) (2024-04-24)

## [2.20.1-develop.1](https://github.com/cheqd/studio/compare/2.20.0...2.20.1-develop.1) (2024-04-24)

## [2.20.0](https://github.com/cheqd/studio/compare/2.19.0...2.20.0) (2024-04-18)


### Features

* Add API key endpoints [DEV-3793] ([#510](https://github.com/cheqd/studio/issues/510)) ([c237502](https://github.com/cheqd/studio/commit/c2375027fe43ea5cfa277b65a1cd20614430ec60))
* Add base endpoints for Stripe integration [DEV-3671] ([#500](https://github.com/cheqd/studio/issues/500)) ([99792c7](https://github.com/cheqd/studio/commit/99792c7de96230b02db1f76d71dd8d431cc1cb08))
* Add endpoints for organisation page [DEV-3848] ([#522](https://github.com/cheqd/studio/issues/522)) ([b5de42b](https://github.com/cheqd/studio/commit/b5de42b47b3cfe7cbf1d5b6d49cefea278402807))


### Bug Fixes

* Add customerId into operation entity [DEV-3732] ([#507](https://github.com/cheqd/studio/issues/507)) ([b580646](https://github.com/cheqd/studio/commit/b580646d2d4e1030ee751c4bd2c1fcc93720f211))
* Reject unauthorized users for /admin/swagger page ([#523](https://github.com/cheqd/studio/issues/523)) ([51f800b](https://github.com/cheqd/studio/commit/51f800b0c907d369dbc9937b735ab934bba7b12f))

## [2.20.0-develop.5](https://github.com/cheqd/studio/compare/2.20.0-develop.4...2.20.0-develop.5) (2024-04-18)


### Bug Fixes

* Reject unauthorized users for /admin/swagger page ([#523](https://github.com/cheqd/studio/issues/523)) ([51f800b](https://github.com/cheqd/studio/commit/51f800b0c907d369dbc9937b735ab934bba7b12f))

## [2.20.0-develop.4](https://github.com/cheqd/studio/compare/2.20.0-develop.3...2.20.0-develop.4) (2024-04-17)


### Features

* Add endpoints for organisation page [DEV-3848] ([#522](https://github.com/cheqd/studio/issues/522)) ([b5de42b](https://github.com/cheqd/studio/commit/b5de42b47b3cfe7cbf1d5b6d49cefea278402807))

## [2.20.0-develop.3](https://github.com/cheqd/studio/compare/2.20.0-develop.2...2.20.0-develop.3) (2024-04-17)


### Features

* Add API key endpoints [DEV-3793] ([#510](https://github.com/cheqd/studio/issues/510)) ([c237502](https://github.com/cheqd/studio/commit/c2375027fe43ea5cfa277b65a1cd20614430ec60))

## [2.20.0-develop.2](https://github.com/cheqd/studio/compare/2.20.0-develop.1...2.20.0-develop.2) (2024-04-15)


### Bug Fixes

* Add customerId into operation entity [DEV-3732] ([#507](https://github.com/cheqd/studio/issues/507)) ([b580646](https://github.com/cheqd/studio/commit/b580646d2d4e1030ee751c4bd2c1fcc93720f211))

## [2.20.0-develop.1](https://github.com/cheqd/studio/compare/2.19.1-develop.1...2.20.0-develop.1) (2024-04-11)


### Features

* Add base endpoints for Stripe integration [DEV-3671] ([#500](https://github.com/cheqd/studio/issues/500)) ([99792c7](https://github.com/cheqd/studio/commit/99792c7de96230b02db1f76d71dd8d431cc1cb08))

## [2.19.1-develop.1](https://github.com/cheqd/studio/compare/2.19.0...2.19.1-develop.1) (2024-04-08)

## [2.19.0](https://github.com/cheqd/studio/compare/2.18.3...2.19.0) (2024-04-05)


### Features

* Stop testing until testnet migration ([#514](https://github.com/cheqd/studio/issues/514)) ([acea57f](https://github.com/cheqd/studio/commit/acea57f38528a72154d8363f17d1ba1f531ac625))
* Support multiple verida networks [DEV-3801] ([#511](https://github.com/cheqd/studio/issues/511)) ([5dd4665](https://github.com/cheqd/studio/commit/5dd4665ad6d90ba139729649bd17fe4eb2d120c8))


### Bug Fixes

* Fix did:vda validator ([#512](https://github.com/cheqd/studio/issues/512)) ([550afcf](https://github.com/cheqd/studio/commit/550afcf91b8cb2545aed40c8ef9c81ded4c72b6f))
* Restrict verida to mainnet and testnet ([#515](https://github.com/cheqd/studio/issues/515)) ([ca27b47](https://github.com/cheqd/studio/commit/ca27b47dcc5ed2ae1ea73e4c8ae4e10fc53f3aef))

## [2.19.0-develop.2](https://github.com/cheqd/studio/compare/2.19.0-develop.1...2.19.0-develop.2) (2024-04-05)


### Bug Fixes

* Restrict verida to mainnet and testnet ([#515](https://github.com/cheqd/studio/issues/515)) ([ca27b47](https://github.com/cheqd/studio/commit/ca27b47dcc5ed2ae1ea73e4c8ae4e10fc53f3aef))

## [2.19.0-develop.1](https://github.com/cheqd/studio/compare/2.18.3...2.19.0-develop.1) (2024-04-05)


### Features

* Stop testing until testnet migration ([#514](https://github.com/cheqd/studio/issues/514)) ([acea57f](https://github.com/cheqd/studio/commit/acea57f38528a72154d8363f17d1ba1f531ac625))
* Support multiple verida networks [DEV-3801] ([#511](https://github.com/cheqd/studio/issues/511)) ([5dd4665](https://github.com/cheqd/studio/commit/5dd4665ad6d90ba139729649bd17fe4eb2d120c8))


### Bug Fixes

* Fix did:vda validator ([#512](https://github.com/cheqd/studio/issues/512)) ([550afcf](https://github.com/cheqd/studio/commit/550afcf91b8cb2545aed40c8ef9c81ded4c72b6f))

## [2.18.3](https://github.com/cheqd/studio/compare/2.18.2...2.18.3) (2024-03-13)

## [2.18.2](https://github.com/cheqd/studio/compare/2.18.1...2.18.2) (2024-03-13)

## [2.18.1](https://github.com/cheqd/studio/compare/2.18.0...2.18.1) (2024-03-12)


### Bug Fixes

* Get rid of tracking data corruption ([#496](https://github.com/cheqd/studio/issues/496)) ([6b50ee8](https://github.com/cheqd/studio/commit/6b50ee81ada4e4d06a73c5db57df38c18855ff63)), closes [#490](https://github.com/cheqd/studio/issues/490)

## [2.18.1-develop.1](https://github.com/cheqd/studio/compare/2.18.0...2.18.1-develop.1) (2024-03-08)


### Bug Fixes

* Get rid of tracking data corruption ([#496](https://github.com/cheqd/studio/issues/496)) ([6b50ee8](https://github.com/cheqd/studio/commit/6b50ee81ada4e4d06a73c5db57df38c18855ff63)), closes [#490](https://github.com/cheqd/studio/issues/490)

## [2.18.0](https://github.com/cheqd/studio/compare/2.17.0...2.18.0) (2024-02-20)


### Features

* Add event tracker  [DEV-3530] ([#486](https://github.com/cheqd/studio/issues/486)) ([45f0661](https://github.com/cheqd/studio/commit/45f0661ddb9da46e507dd69ca9abead106a948fb)), closes [#490](https://github.com/cheqd/studio/issues/490) [#491](https://github.com/cheqd/studio/issues/491)

## [2.18.0-develop.1](https://github.com/cheqd/studio/compare/2.17.0...2.18.0-develop.1) (2024-02-19)


### Features

* Add event tracker  [DEV-3530] ([#486](https://github.com/cheqd/studio/issues/486)) ([45f0661](https://github.com/cheqd/studio/commit/45f0661ddb9da46e507dd69ca9abead106a948fb)), closes [#490](https://github.com/cheqd/studio/issues/490) [#491](https://github.com/cheqd/studio/issues/491)

## [2.17.0](https://github.com/cheqd/studio/compare/2.16.0...2.17.0) (2024-02-19)


### Features

* Allow DID controller switching [DEV-3587] ([#481](https://github.com/cheqd/studio/issues/481)) ([2ef5b09](https://github.com/cheqd/studio/commit/2ef5b09ca9ba64fd1ef11ba7ba9c3cfbb1f499bd))


### Bug Fixes

* Add creds decryption .env ([#475](https://github.com/cheqd/studio/issues/475)) ([d332764](https://github.com/cheqd/studio/commit/d332764cb2a808c8dc1516a1652757fea1dc370c))


## [2.17.0-develop.1](https://github.com/cheqd/studio/compare/2.16.1-develop.1...2.17.0-develop.1) (2024-02-14)


### Features

* Allow DID controller switching [DEV-3587] ([#481](https://github.com/cheqd/studio/issues/481)) ([2ef5b09](https://github.com/cheqd/studio/commit/2ef5b09ca9ba64fd1ef11ba7ba9c3cfbb1f499bd))

## [2.16.1-develop.1](https://github.com/cheqd/studio/compare/2.16.0...2.16.1-develop.1) (2024-01-19)


### Bug Fixes

* Add creds decryption .env ([#475](https://github.com/cheqd/studio/issues/475)) ([d332764](https://github.com/cheqd/studio/commit/d332764cb2a808c8dc1516a1652757fea1dc370c))

## [2.16.0](https://github.com/cheqd/studio/compare/2.15.0...2.16.0) (2024-01-18)


### Features

* Add M2MTokenUserInfoFetcher [DEV-3516] ([#468](https://github.com/cheqd/studio/issues/468)) ([279ec36](https://github.com/cheqd/studio/commit/279ec363f0d1438cf03014762e564a2ee5b6166b)), closes [#469](https://github.com/cheqd/studio/issues/469) [#461](https://github.com/cheqd/studio/issues/461)


### Bug Fixes

* Fix error handling on tracking operations [DEV-3527] ([#461](https://github.com/cheqd/studio/issues/461)) ([53d7dfd](https://github.com/cheqd/studio/commit/53d7dfdcc23d90dba85a681f39ebc724b7fbdcc2))
* Fix for update did [DEV-3494] ([#472](https://github.com/cheqd/studio/issues/472)) ([8a7682e](https://github.com/cheqd/studio/commit/8a7682e49960ab14c58f8363f1afd88dae3cb843))
* Make all the response bodies in predictable format [DEV-3494] ([#454](https://github.com/cheqd/studio/issues/454)) ([b3549d8](https://github.com/cheqd/studio/commit/b3549d841de8885e10dfcf6f034dd37dde3b004a))
* Update email to username in account/create ([#470](https://github.com/cheqd/studio/issues/470)) ([b19a353](https://github.com/cheqd/studio/commit/b19a353a01b0a10ff705b65f3042b32eebc1e6f0))

## [2.16.0-develop.5](https://github.com/cheqd/studio/compare/2.16.0-develop.4...2.16.0-develop.5) (2024-01-17)

## [2.16.0-develop.4](https://github.com/cheqd/studio/compare/2.16.0-develop.3...2.16.0-develop.4) (2024-01-16)


### Bug Fixes

* Fix for update did [DEV-3494] ([#472](https://github.com/cheqd/studio/issues/472)) ([8a7682e](https://github.com/cheqd/studio/commit/8a7682e49960ab14c58f8363f1afd88dae3cb843))

## [2.16.0-develop.3](https://github.com/cheqd/studio/compare/2.16.0-develop.2...2.16.0-develop.3) (2024-01-16)


### Bug Fixes

* Make all the response bodies in predictable format [DEV-3494] ([#454](https://github.com/cheqd/studio/issues/454)) ([b3549d8](https://github.com/cheqd/studio/commit/b3549d841de8885e10dfcf6f034dd37dde3b004a))

## [2.16.0-develop.2](https://github.com/cheqd/studio/compare/2.16.0-develop.1...2.16.0-develop.2) (2024-01-12)


### Bug Fixes

* Update email to username in account/create ([#470](https://github.com/cheqd/studio/issues/470)) ([b19a353](https://github.com/cheqd/studio/commit/b19a353a01b0a10ff705b65f3042b32eebc1e6f0))

## [2.16.0-develop.1](https://github.com/cheqd/studio/compare/2.15.1-develop.1...2.16.0-develop.1) (2024-01-12)


### Features

* Add M2MTokenUserInfoFetcher [DEV-3516] ([#468](https://github.com/cheqd/studio/issues/468)) ([279ec36](https://github.com/cheqd/studio/commit/279ec363f0d1438cf03014762e564a2ee5b6166b)), closes [#469](https://github.com/cheqd/studio/issues/469) [#461](https://github.com/cheqd/studio/issues/461)

## [2.15.1-develop.1](https://github.com/cheqd/studio/compare/2.15.0...2.15.1-develop.1) (2024-01-11)


### Bug Fixes

* Fix error handling on tracking operations [DEV-3527] ([#461](https://github.com/cheqd/studio/issues/461)) ([53d7dfd](https://github.com/cheqd/studio/commit/53d7dfdcc23d90dba85a681f39ebc724b7fbdcc2))

## [2.15.0](https://github.com/cheqd/studio/compare/2.14.0...2.15.0) (2024-01-05)


### Features

* Add did import api [DEV-3487] ([#457](https://github.com/cheqd/studio/issues/457)) ([75232f0](https://github.com/cheqd/studio/commit/75232f0b73db254c77e1ac42f4f7737526831453))


### Bug Fixes

* Removed redundant import ([6f10d61](https://github.com/cheqd/studio/commit/6f10d612013e4f89db56f50846d8cb24c767e051))
* Support did:vda in validator [DEV-3498] ([#459](https://github.com/cheqd/studio/issues/459)) ([2176e84](https://github.com/cheqd/studio/commit/2176e84fc3abbe4422a555c0b228ff10c712116c))

## [2.15.0-develop.3](https://github.com/cheqd/studio/compare/2.15.0-develop.2...2.15.0-develop.3) (2024-01-05)

## [2.15.0-develop.2](https://github.com/cheqd/studio/compare/2.15.0-develop.1...2.15.0-develop.2) (2024-01-05)


### Bug Fixes

* Support did:vda in validator [DEV-3498] ([#459](https://github.com/cheqd/studio/issues/459)) ([2176e84](https://github.com/cheqd/studio/commit/2176e84fc3abbe4422a555c0b228ff10c712116c))

## [2.15.0-develop.1](https://github.com/cheqd/studio/compare/2.14.0...2.15.0-develop.1) (2024-01-04)


### Features

* Add did import api [DEV-3487] ([#457](https://github.com/cheqd/studio/issues/457)) ([75232f0](https://github.com/cheqd/studio/commit/75232f0b73db254c77e1ac42f4f7737526831453))


### Bug Fixes

* Removed redundant import ([6f10d61](https://github.com/cheqd/studio/commit/6f10d612013e4f89db56f50846d8cb24c767e051))

## [2.14.0](https://github.com/cheqd/studio/compare/2.13.0...2.14.0) (2023-12-26)


### Features

* Add key/import api [DEV-3486] ([#448](https://github.com/cheqd/studio/issues/448)) ([e6fcece](https://github.com/cheqd/studio/commit/e6fceced31dc1f752b9ebde9aa00a4bde8b07d9f))


### Bug Fixes

* Bump package version ([3ff8db5](https://github.com/cheqd/studio/commit/3ff8db5ae796edf5bab45b6b61ffba655709bb9d))
* Fix CHANGELOG ([d9ed09f](https://github.com/cheqd/studio/commit/d9ed09f90030ec95d5944699dcac75fe698d83e9))
* Fix CHANGELOG ([0783367](https://github.com/cheqd/studio/commit/07833678794729ca409af802a2c58a34a3e3461d))
* Move payloads to e2e folder ([#452](https://github.com/cheqd/studio/issues/452)) ([a20e80d](https://github.com/cheqd/studio/commit/a20e80d118cc9478d633a601a64f8e77b726aa37))

## [2.12.0](https://github.com/cheqd/studio/compare/2.11.0...2.12.0) (2023-12-20)


### Features

* Add makeFeePayment for /presentation/verify [DEV-3400] ([#429](https://github.com/cheqd/studio/issues/429)) ([940f9fa](https://github.com/cheqd/studio/commit/940f9fa995334ddb27b29ddb3beee296031cf2da)), closes [#435](https://github.com/cheqd/studio/issues/435)

## [2.12.0-develop.1](https://github.com/cheqd/studio/compare/2.11.0...2.12.0-develop.1) (2023-12-08)


### Features

* Add makeFeePayment for /presentation/verify [DEV-3400] ([#429](https://github.com/cheqd/studio/issues/429)) ([940f9fa](https://github.com/cheqd/studio/commit/940f9fa995334ddb27b29ddb3beee296031cf2da)), closes [#435](https://github.com/cheqd/studio/issues/435)

## [2.11.0](https://github.com/cheqd/studio/compare/2.10.0...2.11.0) (2023-11-10)


### Features

* Add resource tracking [DEV-3395] ([#423](https://github.com/cheqd/studio/issues/423)) ([9b49b40](https://github.com/cheqd/studio/commit/9b49b40576e793511dee96962c045fed76356cd6))
* Implement new customer relationships due to the new db structure [DEV-3217] ([#406](https://github.com/cheqd/studio/issues/406)) ([a8d9590](https://github.com/cheqd/studio/commit/a8d95906fb8c1f689ce8a31e2551bbd7c39e48b5))


### Bug Fixes

* Make releaserc, prettier and linters the same as in other projects ([#417](https://github.com/cheqd/studio/issues/417)) ([c05c404](https://github.com/cheqd/studio/commit/c05c404e840e1dc35561042e16a28ad7a2305503))

## [2.11.0-develop.3](https://github.com/cheqd/studio/compare/2.11.0-develop.2...2.11.0-develop.3) (2023-11-09)

## [2.11.0-develop.2](https://github.com/cheqd/studio/compare/2.11.0-develop.1...2.11.0-develop.2) (2023-11-08)


### Features

* Add resource tracking [DEV-3395] ([#423](https://github.com/cheqd/studio/issues/423)) ([9b49b40](https://github.com/cheqd/studio/commit/9b49b40576e793511dee96962c045fed76356cd6))

## [2.11.0-develop.1](https://github.com/cheqd/studio/compare/2.10.1-develop.1...2.11.0-develop.1) (2023-11-02)


### Features

* Implement new customer relationships due to the new db structure [DEV-3217] ([#406](https://github.com/cheqd/studio/issues/406)) ([a8d9590](https://github.com/cheqd/studio/commit/a8d95906fb8c1f689ce8a31e2551bbd7c39e48b5))

## [2.10.1-develop.1](https://github.com/cheqd/studio/compare/2.10.0...2.10.1-develop.1) (2023-10-31)


### Bug Fixes

* Make releaserc, prettier and linters the same as in other projects ([#417](https://github.com/cheqd/studio/issues/417)) ([c05c404](https://github.com/cheqd/studio/commit/c05c404e840e1dc35561042e16a28ad7a2305503))

## [2.10.0](https://github.com/cheqd/studio/compare/2.9.3...2.10.0) (2023-10-24)


### Features

* Improve /did/create API [DEV-3197] ([#388](https://github.com/cheqd/studio/issues/388)) ([9791dc6](https://github.com/cheqd/studio/commit/9791dc606e7afdf37ad1b78af68b3c6e45d9883f))


### Bug Fixes

* Investigate frequent logouts on Credential Service [DEV-3251] ([#395](https://github.com/cheqd/studio/issues/395)) ([14693c3](https://github.com/cheqd/studio/commit/14693c34d4875314dbdc175f99bfe704b0b7a797))

## [2.10.0-develop.2](https://github.com/cheqd/studio/compare/2.10.0-develop.1...2.10.0-develop.2) (2023-10-23)

## [2.10.0-develop.1](https://github.com/cheqd/studio/compare/2.9.4-develop.3...2.10.0-develop.1) (2023-10-16)


### Features

* Improve /did/create API [DEV-3197] ([#388](https://github.com/cheqd/studio/issues/388)) ([9791dc6](https://github.com/cheqd/studio/commit/9791dc606e7afdf37ad1b78af68b3c6e45d9883f))

## [2.9.4-develop.3](https://github.com/cheqd/studio/compare/2.9.4-develop.2...2.9.4-develop.3) (2023-09-29)


### Bug Fixes

* Investigate frequent logouts on Credential Service [DEV-3251] ([#395](https://github.com/cheqd/studio/issues/395)) ([14693c3](https://github.com/cheqd/studio/commit/14693c34d4875314dbdc175f99bfe704b0b7a797))

## [2.9.4-develop.2](https://github.com/cheqd/studio/compare/2.9.4-develop.1...2.9.4-develop.2) (2023-09-20)

## [2.9.4-develop.1](https://github.com/cheqd/studio/compare/2.9.3...2.9.4-develop.1) (2023-09-20)

## [2.9.3](https://github.com/cheqd/studio/compare/2.9.2...2.9.3) (2023-09-12)

## [2.9.3-develop.1](https://github.com/cheqd/studio/compare/2.9.2...2.9.3-develop.1) (2023-09-12)

## [2.9.2](https://github.com/cheqd/studio/compare/2.9.1...2.9.2) (2023-09-12)


### Bug Fixes

* Add DID deactivation check for credential issuing [DEV-3136] ([#345](https://github.com/cheqd/studio/issues/345)) ([023bba1](https://github.com/cheqd/studio/commit/023bba186b61009fec22cc8af5f817cae6fed2bd))
* Check API responses are provided correctly in Swagger document [DEV-3133] ([#359](https://github.com/cheqd/studio/issues/359)) ([5b13ffa](https://github.com/cheqd/studio/commit/5b13ffa012624f9fc1d64f4bb1ba2a3789aed93c))
* Enable updated state explicitly ([c3d9170](https://github.com/cheqd/studio/commit/c3d9170e7c1d305e1a46422002b3a217279e7514))

## [2.9.2-develop.3](https://github.com/cheqd/studio/compare/2.9.2-develop.2...2.9.2-develop.3) (2023-09-08)


### Bug Fixes

* Add DID deactivation check for credential issuing [DEV-3136] ([#345](https://github.com/cheqd/studio/issues/345)) ([023bba1](https://github.com/cheqd/studio/commit/023bba186b61009fec22cc8af5f817cae6fed2bd))

## [2.9.2-develop.2](https://github.com/cheqd/studio/compare/2.9.2-develop.1...2.9.2-develop.2) (2023-09-07)


### Bug Fixes

* Check API responses are provided correctly in Swagger document [DEV-3133] ([#359](https://github.com/cheqd/studio/issues/359)) ([5b13ffa](https://github.com/cheqd/studio/commit/5b13ffa012624f9fc1d64f4bb1ba2a3789aed93c))

## [2.9.2-develop.1](https://github.com/cheqd/studio/compare/2.9.1...2.9.2-develop.1) (2023-09-07)


### Bug Fixes

* Enable updated state explicitly ([c3d9170](https://github.com/cheqd/studio/commit/c3d9170e7c1d305e1a46422002b3a217279e7514))

## [2.9.1](https://github.com/cheqd/studio/compare/2.9.0...2.9.1) (2023-09-06)


### Bug Fixes

* Bump to original patch release + remove intermittent patch ([#369](https://github.com/cheqd/studio/issues/369)) ([8ec1705](https://github.com/cheqd/studio/commit/8ec17058ba2e54e2b39452cbcd2d81d99cac603f))
* Fix namespace lookup [DEV-3150] ([#360](https://github.com/cheqd/studio/issues/360)) ([53cc021](https://github.com/cheqd/studio/commit/53cc0213ac00bad3a7a4dacc75c2aefab2c212e4))
* Fix problem with 'verifyStatus=true' parameter in '/credential/verify' API [DEV-3170] ([#368](https://github.com/cheqd/studio/issues/368)) ([309e980](https://github.com/cheqd/studio/commit/309e980af50361e93d815aa9e9c1bec82838eb6f))
* Fix problem with `/status-list/update/encrypted` API - it doesn't work [DEV-3182] ([#366](https://github.com/cheqd/studio/issues/366)) ([fbb7af4](https://github.com/cheqd/studio/commit/fbb7af433dfad2d34dc1a8e4e5e96acf116e7a2c))
* Revert monkey-patch (seems like a bad merge) [DEV-3181] ([#365](https://github.com/cheqd/studio/issues/365)) ([e2cc72c](https://github.com/cheqd/studio/commit/e2cc72c8e8701aeba954853445e5d5600adb35f9))

## [2.9.1-develop.5](https://github.com/cheqd/studio/compare/2.9.1-develop.4...2.9.1-develop.5) (2023-09-06)


### Bug Fixes

* Bump to original patch release + remove intermittent patch ([#369](https://github.com/cheqd/studio/issues/369)) ([8ec1705](https://github.com/cheqd/studio/commit/8ec17058ba2e54e2b39452cbcd2d81d99cac603f))

## [2.9.1-develop.4](https://github.com/cheqd/studio/compare/2.9.1-develop.3...2.9.1-develop.4) (2023-09-05)


### Bug Fixes

* Fix problem with 'verifyStatus=true' parameter in '/credential/verify' API [DEV-3170] ([#368](https://github.com/cheqd/studio/issues/368)) ([309e980](https://github.com/cheqd/studio/commit/309e980af50361e93d815aa9e9c1bec82838eb6f))

## [2.9.1-develop.3](https://github.com/cheqd/studio/compare/2.9.1-develop.2...2.9.1-develop.3) (2023-09-05)


### Bug Fixes

* Fix problem with `/status-list/update/encrypted` API - it doesn't work [DEV-3182] ([#366](https://github.com/cheqd/studio/issues/366)) ([fbb7af4](https://github.com/cheqd/studio/commit/fbb7af433dfad2d34dc1a8e4e5e96acf116e7a2c))

## [2.9.1-develop.2](https://github.com/cheqd/studio/compare/2.9.1-develop.1...2.9.1-develop.2) (2023-09-04)


### Bug Fixes

* Revert monkey-patch (seems like a bad merge) [DEV-3181] ([#365](https://github.com/cheqd/studio/issues/365)) ([e2cc72c](https://github.com/cheqd/studio/commit/e2cc72c8e8701aeba954853445e5d5600adb35f9))

## [2.9.1-develop.1](https://github.com/cheqd/studio/compare/2.9.0...2.9.1-develop.1) (2023-08-31)


### Bug Fixes

* Fix namespace lookup [DEV-3150] ([#360](https://github.com/cheqd/studio/issues/360)) ([53cc021](https://github.com/cheqd/studio/commit/53cc0213ac00bad3a7a4dacc75c2aefab2c212e4))

## [2.9.0](https://github.com/cheqd/studio/compare/2.8.0...2.9.0) (2023-08-29)


### Features

* Added encrypted StatusList APIs + enhanced type safety ([#350](https://github.com/cheqd/studio/issues/350)) ([951e2b4](https://github.com/cheqd/studio/commit/951e2b45af6299b09e16d6037baa9c5eaf595068))
* Change from `did/:did` to `did/search/:didUrl` endpoint and support query parameters for DID endpoint in Credential Service [DEV-3097] ([#331](https://github.com/cheqd/studio/issues/331)) ([4e34b76](https://github.com/cheqd/studio/commit/4e34b76f1a9695cf48ae8551feb24840e4c0d4d6))


### Bug Fixes

* Credential Service Staging - Resolve issue with page not loading and broken login [DEV-3162] ([#358](https://github.com/cheqd/studio/issues/358)) ([419d2ec](https://github.com/cheqd/studio/commit/419d2ecb65bb9b365bf9aae5bc8e39e9a08d79ea))
* Fix problem with agent initialize [DEV-3146] ([#346](https://github.com/cheqd/studio/issues/346)) ([45e1074](https://github.com/cheqd/studio/commit/45e1074925c6262d8034df1a0e3a5311987d36c2))
* Validate did access on operation ([#351](https://github.com/cheqd/studio/issues/351)) ([8bbfce1](https://github.com/cheqd/studio/commit/8bbfce19a462e78004f7a8f884929ee89d8fcc40))

## [2.9.0-develop.7](https://github.com/cheqd/studio/compare/2.9.0-develop.6...2.9.0-develop.7) (2023-08-29)

## [2.9.0-develop.6](https://github.com/cheqd/studio/compare/2.9.0-develop.5...2.9.0-develop.6) (2023-08-29)

## [2.9.0-develop.5](https://github.com/cheqd/studio/compare/2.9.0-develop.4...2.9.0-develop.5) (2023-08-29)


### Bug Fixes

* Credential Service Staging - Resolve issue with page not loading and broken login [DEV-3162] ([#358](https://github.com/cheqd/studio/issues/358)) ([419d2ec](https://github.com/cheqd/studio/commit/419d2ecb65bb9b365bf9aae5bc8e39e9a08d79ea))

## [2.9.0-develop.4](https://github.com/cheqd/studio/compare/2.9.0-develop.3...2.9.0-develop.4) (2023-08-25)


### Features

* Added encrypted StatusList APIs + enhanced type safety ([#350](https://github.com/cheqd/studio/issues/350)) ([951e2b4](https://github.com/cheqd/studio/commit/951e2b45af6299b09e16d6037baa9c5eaf595068))

## [2.9.0-develop.3](https://github.com/cheqd/studio/compare/2.9.0-develop.2...2.9.0-develop.3) (2023-08-23)


### Bug Fixes

* Validate did access on operation ([#351](https://github.com/cheqd/studio/issues/351)) ([8bbfce1](https://github.com/cheqd/studio/commit/8bbfce19a462e78004f7a8f884929ee89d8fcc40))

## [2.9.0-develop.2](https://github.com/cheqd/studio/compare/2.9.0-develop.1...2.9.0-develop.2) (2023-08-21)


### Bug Fixes

* Fix problem with agent initialize [DEV-3146] ([#346](https://github.com/cheqd/studio/issues/346)) ([45e1074](https://github.com/cheqd/studio/commit/45e1074925c6262d8034df1a0e3a5311987d36c2))

## [2.9.0-develop.1](https://github.com/cheqd/studio/compare/2.8.0...2.9.0-develop.1) (2023-08-18)


### Features

* Change from `did/:did` to `did/search/:didUrl` endpoint and support query parameters for DID endpoint in Credential Service [DEV-3097] ([#331](https://github.com/cheqd/studio/issues/331)) ([4e34b76](https://github.com/cheqd/studio/commit/4e34b76f1a9695cf48ae8551feb24840e4c0d4d6))

## [2.8.0](https://github.com/cheqd/studio/compare/2.7.1...2.8.0) (2023-08-15)


### Features

* Account bootstrapping [DEV-3051] ([#306](https://github.com/cheqd/studio/issues/306)) ([d157535](https://github.com/cheqd/studio/commit/d15753545d0b90d499e083ea6219bf28f97913ff))
* Remove `DEFAULT_CUSTOMER_ID` [DEV-2851] ([#318](https://github.com/cheqd/studio/issues/318)) ([c072af6](https://github.com/cheqd/studio/commit/c072af6a96ac5485e54b976753fa48f852fd8354))


### Bug Fixes

* Add data reset before each check ([#326](https://github.com/cheqd/studio/issues/326)) ([659a120](https://github.com/cheqd/studio/commit/659a120e5dd6221d32b0132802c381ca819860a0))
* Add M2M token refreshing [DEV-3117] ([#327](https://github.com/cheqd/studio/issues/327)) ([be04d92](https://github.com/cheqd/studio/commit/be04d928669fe1637c9bea795566bbcb80c61360))
* Added base reference syntax + error handling [DEV-3127] ([#338](https://github.com/cheqd/studio/issues/338)) ([4b6048d](https://github.com/cheqd/studio/commit/4b6048d0029b0f25eeb838e845923af5ef252a7a))
* Cleanups ([#314](https://github.com/cheqd/studio/issues/314)) ([3b8e4ad](https://github.com/cheqd/studio/commit/3b8e4adaa3154ce4df793d14777be978b05a91e9))
* Cleanups [DEV-3050] ([#307](https://github.com/cheqd/studio/issues/307)) ([2e6b969](https://github.com/cheqd/studio/commit/2e6b9699203b8e013bf5e36a03a396d4a0bc649e))
* Faucet setup configuration variables [DEV-3135] ([#342](https://github.com/cheqd/studio/issues/342)) ([eb7feac](https://github.com/cheqd/studio/commit/eb7feac647e96bf1a5fab79bbbc891e4007539cc))
* Fix auth button ([#324](https://github.com/cheqd/studio/issues/324)) ([3f88668](https://github.com/cheqd/studio/commit/3f8866847b0a90534a80a0a131604cb148c8b701))
* Implement dynamic login/logout button based on user's logged in state [DEV-3092] ([#316](https://github.com/cheqd/studio/issues/316)) ([4a2e40d](https://github.com/cheqd/studio/commit/4a2e40d685d3ed7b3a69298f8fd4dbc5b6d82f2c))
* Move to using scopes correctly from LogTo [DEV-3090] ([#317](https://github.com/cheqd/studio/issues/317)) ([3f5e16b](https://github.com/cheqd/studio/commit/3f5e16bab1b2b8b2c937cb353692a2734a98dba3))
* Swagger UI fixes and other small tech debts [DEV-3121] ([#339](https://github.com/cheqd/studio/issues/339)) ([d7b3daa](https://github.com/cheqd/studio/commit/d7b3daa0e2f0d7b6958124c93099561b353a0f5d))


### Reverts

* LOGTO_MANAGEMENT_API config variable ([afdccbc](https://github.com/cheqd/studio/commit/afdccbc0e0eb2b7b1c8216b0b411017aa5973e48))

## [2.8.0-develop.4](https://github.com/cheqd/studio/compare/2.8.0-develop.3...2.8.0-develop.4) (2023-08-15)

### Bug Fixes

* Faucet setup configuration variables [DEV-3135] ([#342](https://github.com/cheqd/studio/issues/342)) ([eb7feac](https://github.com/cheqd/studio/commit/eb7feac647e96bf1a5fab79bbbc891e4007539cc))

## [2.8.0-develop.3](https://github.com/cheqd/studio/compare/2.8.0-develop.2...2.8.0-develop.3) (2023-08-15)


### Bug Fixes

* Added base reference syntax + error handling [DEV-3127] ([#338](https://github.com/cheqd/studio/issues/338)) ([4b6048d](https://github.com/cheqd/studio/commit/4b6048d0029b0f25eeb838e845923af5ef252a7a))

## [2.8.0-develop.2](https://github.com/cheqd/studio/compare/2.8.0-develop.1...2.8.0-develop.2) (2023-08-14)


### Bug Fixes

* Swagger UI fixes and other small tech debts [DEV-3121] ([#339](https://github.com/cheqd/studio/issues/339)) ([d7b3daa](https://github.com/cheqd/studio/commit/d7b3daa0e2f0d7b6958124c93099561b353a0f5d))

## [2.8.0-develop.1](https://github.com/cheqd/studio/compare/2.7.0...2.8.0-develop.1) (2023-08-10)

### Features

* Account bootstrapping [DEV-3051] ([#306](https://github.com/cheqd/studio/issues/306)) ([d157535](https://github.com/cheqd/studio/commit/d15753545d0b90d499e083ea6219bf28f97913ff))
* Remove `DEFAULT_CUSTOMER_ID` [DEV-2851] ([#318](https://github.com/cheqd/studio/issues/318)) ([c072af6](https://github.com/cheqd/studio/commit/c072af6a96ac5485e54b976753fa48f852fd8354))

### Bug Fixes

* Add data reset before each check ([#326](https://github.com/cheqd/studio/issues/326)) ([659a120](https://github.com/cheqd/studio/commit/659a120e5dd6221d32b0132802c381ca819860a0))
* Add M2M token refreshing [DEV-3117] ([#327](https://github.com/cheqd/studio/issues/327)) ([be04d92](https://github.com/cheqd/studio/commit/be04d928669fe1637c9bea795566bbcb80c61360))
* Cleanups ([#314](https://github.com/cheqd/studio/issues/314)) ([3b8e4ad](https://github.com/cheqd/studio/commit/3b8e4adaa3154ce4df793d14777be978b05a91e9))
* Cleanups [DEV-3050] ([#307](https://github.com/cheqd/studio/issues/307)) ([2e6b969](https://github.com/cheqd/studio/commit/2e6b9699203b8e013bf5e36a03a396d4a0bc649e))
* Fix auth button ([#324](https://github.com/cheqd/studio/issues/324)) ([3f88668](https://github.com/cheqd/studio/commit/3f8866847b0a90534a80a0a131604cb148c8b701))
* Implement dynamic login/logout button based on user's logged in state [DEV-3092] ([#316](https://github.com/cheqd/studio/issues/316)) ([4a2e40d](https://github.com/cheqd/studio/commit/4a2e40d685d3ed7b3a69298f8fd4dbc5b6d82f2c))
* Move to using scopes correctly from LogTo [DEV-3090] ([#317](https://github.com/cheqd/studio/issues/317)) ([3f5e16b](https://github.com/cheqd/studio/commit/3f5e16bab1b2b8b2c937cb353692a2734a98dba3))

## [2.7.1](https://github.com/cheqd/studio/compare/2.7.0...2.7.1) (2023-08-11)

### Bug Fixes

* Fix host in swagger.json for gitbook displaying [DEV-3122] ([#332](https://github.com/cheqd/studio/issues/332)) ([b99873d](https://github.com/cheqd/studio/commit/b99873d2485ce90f84fcf18246b83528b4437bc3))

## [2.7.0](https://github.com/cheqd/studio/compare/2.6.3...2.7.0) (2023-08-10)

## [2.7.0-develop.6](https://github.com/cheqd/studio/compare/2.7.0-develop.5...2.7.0-develop.6) (2023-08-10)

### Features

* Account bootstrapping [DEV-3051] ([#306](https://github.com/cheqd/studio/issues/306)) ([d157535](https://github.com/cheqd/studio/commit/d15753545d0b90d499e083ea6219bf28f97913ff))

## [2.7.0-develop.5](https://github.com/cheqd/studio/compare/2.7.0-develop.4...2.7.0-develop.5) (2023-08-10)

### Bug Fixes

* Add M2M token refreshing [DEV-3117] ([#327](https://github.com/cheqd/studio/issues/327))
    ([be04d92](https://github.com/cheqd/studio/commit/be04d928669fe1637c9bea795566bbcb80c61360))

## [2.7.0-develop.4](https://github.com/cheqd/studio/compare/2.7.0-develop.3...2.7.0-develop.4) (2023-08-09)

### Bug Fixes

* Add data reset before each check ([#326](https://github.com/cheqd/studio/issues/326))
    ([659a120](https://github.com/cheqd/studio/commit/659a120e5dd6221d32b0132802c381ca819860a0))

## [2.7.0-develop.3](https://github.com/cheqd/studio/compare/2.7.0-develop.2...2.7.0-develop.3) (2023-08-07)

### Bug Fixes

* Fix auth button ([#324](https://github.com/cheqd/studio/issues/324))
    ([3f88668](https://github.com/cheqd/studio/commit/3f8866847b0a90534a80a0a131604cb148c8b701))

## [2.7.0-develop.2](https://github.com/cheqd/studio/compare/2.7.0-develop.1...2.7.0-develop.2) (2023-08-07)

### Bug Fixes

* Implement dynamic login/logout button based on user's logged in state [DEV-3092]
    ([#316](https://github.com/cheqd/studio/issues/316))
    ([4a2e40d](https://github.com/cheqd/studio/commit/4a2e40d685d3ed7b3a69298f8fd4dbc5b6d82f2c))
* Move to using scopes correctly from LogTo [DEV-3090]
    ([#317](https://github.com/cheqd/studio/issues/317))
    ([3f5e16b](https://github.com/cheqd/studio/commit/3f5e16bab1b2b8b2c937cb353692a2734a98dba3))

## [2.7.0-develop.1](https://github.com/cheqd/studio/compare/2.6.4-develop.1...2.7.0-develop.1) (2023-08-04)

### Features

* Remove `DEFAULT_CUSTOMER_ID` [DEV-2851] ([#318](https://github.com/cheqd/studio/issues/318))
    ([c072af6](https://github.com/cheqd/studio/commit/c072af6a96ac5485e54b976753fa48f852fd8354))

## [2.6.4-develop.1](https://github.com/cheqd/studio/compare/2.6.3...2.6.4-develop.1) (2023-08-02)

### Bug Fixes

* Cleanups ([#314](https://github.com/cheqd/studio/issues/314))
    ([3b8e4ad](https://github.com/cheqd/studio/commit/3b8e4adaa3154ce4df793d14777be978b05a91e9))
* Cleanups [DEV-3050] ([#307](https://github.com/cheqd/studio/issues/307))
    ([2e6b969](https://github.com/cheqd/studio/commit/2e6b9699203b8e013bf5e36a03a396d4a0bc649e))

## [2.6.3-develop.2](https://github.com/cheqd/studio/compare/2.6.3-develop.1...2.6.3-develop.2) (2023-08-02)

* Add host and schemes sections into swagger.json ([#328](https://github.com/cheqd/studio/issues/328)) ([9022ec1](https://github.com/cheqd/studio/commit/9022ec153fce2162487e660eb8159002f4a7244c))

## [2.6.3](https://github.com/cheqd/studio/compare/2.6.2...2.6.3) (2023-08-01)

### Bug Fixes

* Cleanups ([#314](https://github.com/cheqd/studio/issues/314))
    ([3b8e4ad](https://github.com/cheqd/studio/commit/3b8e4adaa3154ce4df793d14777be978b05a91e9))
* Fix status update swagger ([#313](https://github.com/cheqd/studio/issues/313))
    ([4468c5f](https://github.com/cheqd/studio/commit/4468c5fb6078acbbd66a362f7939f3f4209b3e1a))

## [2.6.3-develop.1](https://github.com/cheqd/studio/compare/2.6.2...2.6.3-develop.1) (2023-08-01)

### Bug Fixes

* Cleanups [DEV-3050] ([#307](https://github.com/cheqd/studio/issues/307))
    ([2e6b969](https://github.com/cheqd/studio/commit/2e6b9699203b8e013bf5e36a03a396d4a0bc649e))

## [2.6.2](https://github.com/cheqd/studio/compare/2.6.1...2.6.2) (2023-07-25)

### Bug Fixes

* Cleanups ([#305](https://github.com/cheqd/studio/issues/305))
    ([988fb58](https://github.com/cheqd/studio/commit/988fb58025b647587e11c5268f1911513b28e400))
* Fix chain of responsibility setting up [DEV-3047] ([#303](https://github.com/cheqd/studio/issues/303))
    ([6312601](https://github.com/cheqd/studio/commit/6312601a98439882853a181b2b0420f9211f91fc))
* Fix verifyCredential && resolve function ([#304](https://github.com/cheqd/studio/issues/304))
    ([bcafb54](https://github.com/cheqd/studio/commit/bcafb54d182094fad092a51b2248e9fcfc899d6b))

## [2.6.1](https://github.com/cheqd/studio/compare/2.6.0...2.6.1) (2023-07-19)

## [2.6.1-develop.4](https://github.com/cheqd/studio/compare/2.6.1-develop.3...2.6.1-develop.4) (2023-07-25)

### Bug Fixes

* Fix issue with broken webhook being used for setting default user role in LogTo [DEV-2962]
    ([#298](https://github.com/cheqd/studio/issues/298))
    ([1d58103](https://github.com/cheqd/studio/commit/1d581034958c98ad64b3aef3d755db27301865c6))
* Cleanups ([#305](https://github.com/cheqd/studio/issues/305))
    ([988fb58](https://github.com/cheqd/studio/commit/988fb58025b647587e11c5268f1911513b28e400))

## [2.6.1-develop.3](https://github.com/cheqd/studio/compare/2.6.1-develop.2...2.6.1-develop.3) (2023-07-25)

### Bug Fixes

* Fix verifyCredential && resolve function ([#304](https://github.com/cheqd/studio/issues/304))
    ([bcafb54](https://github.com/cheqd/studio/commit/bcafb54d182094fad092a51b2248e9fcfc899d6b))

## [2.6.1-develop.2](https://github.com/cheqd/studio/compare/2.6.1-develop.1...2.6.1-develop.2) (2023-07-24)

### Bug Fixes

* Fix chain of responsibility setting up [DEV-3047] ([#303](https://github.com/cheqd/studio/issues/303))
    ([6312601](https://github.com/cheqd/studio/commit/6312601a98439882853a181b2b0420f9211f91fc))

## [2.6.1-develop.1](https://github.com/cheqd/studio/compare/2.6.0...2.6.1-develop.1) (2023-07-17)

### Bug Fixes

* Fix issue with broken webhook being used for setting default user role in LogTo [DEV-2962]
    ([#298](https://github.com/cheqd/studio/issues/298))
    ([1d58103](https://github.com/cheqd/studio/commit/1d581034958c98ad64b3aef3d755db27301865c6))

## [2.6.0](https://github.com/cheqd/studio/compare/2.5.0...2.6.0) (2023-07-13)

### Features

* Generate Swagger docs automatically using semantic release [DEV-2773]
    ([#292](https://github.com/cheqd/studio/issues/292))
    ([38441d0](https://github.com/cheqd/studio/commit/38441d06617963a3350021bbe899f6f24342a3b3))

## [2.6.0-develop.1](https://github.com/cheqd/studio/compare/2.5.0...2.6.0-develop.1) (2023-07-13)

### Features

* Generate Swagger docs automatically using semantic release [DEV-2773]
    ([#292](https://github.com/cheqd/studio/issues/292))
    ([38441d0](https://github.com/cheqd/studio/commit/38441d06617963a3350021bbe899f6f24342a3b3))

## [2.5.0](https://github.com/cheqd/studio/compare/2.4.1...2.5.0) (2023-07-11)

### Features

* Add credential-status check API [DEV-2940] ([#293](https://github.com/cheqd/studio/issues/293))
    ([34ad827](https://github.com/cheqd/studio/commit/34ad82732d5bb411903c29f385e694d58c72d958))
* Add Default role assigning while creating and account or signing in [DEV-2905]
    ([#286](https://github.com/cheqd/studio/issues/286))
    ([c99bed2](https://github.com/cheqd/studio/commit/c99bed205cd2821e5ff14d76a4f78f160faeb967))
* Add verify presentation API and update StatusList APIs [DEV-2811] & [DEV-2669]
    ([#265](https://github.com/cheqd/studio/issues/265))
    ([4e43430](https://github.com/cheqd/studio/commit/4e43430c221a5e6029f446a6a6bca1617745ab53))

### Bug Fixes

* Add policies to Verification API [DEV-2951] ([#294](https://github.com/cheqd/studio/issues/294))
    ([d3c6ea9](https://github.com/cheqd/studio/commit/d3c6ea91a6319ab8ba7b1bfd65b9c553063624e8))
* Fix issue with broken webhook being used for setting default user role in LogTo [DEV-2962]
    ([#295](https://github.com/cheqd/studio/issues/295))
    ([a3c8fde](https://github.com/cheqd/studio/commit/a3c8fde62d9b3c75d6e8efefd49bbd1d1fd6d6a0))

## [2.5.0-develop.1](https://github.com/cheqd/studio/compare/2.4.1...2.5.0-develop.1) (2023-07-11)

### Features

* Add credential-status check API [DEV-2940] ([#293](https://github.com/cheqd/studio/issues/293))
    ([34ad827](https://github.com/cheqd/studio/commit/34ad82732d5bb411903c29f385e694d58c72d958))
* Add Default role assigning while creating and account or signing in [DEV-2905]
    ([#286](https://github.com/cheqd/studio/issues/286))
    ([c99bed2](https://github.com/cheqd/studio/commit/c99bed205cd2821e5ff14d76a4f78f160faeb967))
* Add verify presentation API and update StatusList APIs [DEV-2811] & [DEV-2669]
    ([#265](https://github.com/cheqd/studio/issues/265))
    ([4e43430](https://github.com/cheqd/studio/commit/4e43430c221a5e6029f446a6a6bca1617745ab53))

### Bug Fixes

* Add policies to Verification API [DEV-2951] ([#294](https://github.com/cheqd/studio/issues/294))
    ([d3c6ea9](https://github.com/cheqd/studio/commit/d3c6ea91a6319ab8ba7b1bfd65b9c553063624e8))
* Fix issue with broken webhook being used for setting default user role in LogTo [DEV-2962]
    ([#295](https://github.com/cheqd/studio/issues/295))
    ([a3c8fde](https://github.com/cheqd/studio/commit/a3c8fde62d9b3c75d6e8efefd49bbd1d1fd6d6a0))

## [2.4.0-develop.11](https://github.com/cheqd/studio/compare/2.4.0-develop.10...2.4.0-develop.11) (2023-07-11)

### Bug Fixes

* Fix issue with broken webhook being used for setting default user role in LogTo [DEV-2962]
    ([#295](https://github.com/cheqd/studio/issues/295))
    ([a3c8fde](https://github.com/cheqd/studio/commit/a3c8fde62d9b3c75d6e8efefd49bbd1d1fd6d6a0))

## [2.4.0-develop.10](https://github.com/cheqd/studio/compare/2.4.0-develop.9...2.4.0-develop.10) (2023-07-11)

### Features

* Add credential-status check API [DEV-2940] ([#293](https://github.com/cheqd/studio/issues/293))
    ([34ad827](https://github.com/cheqd/studio/commit/34ad82732d5bb411903c29f385e694d58c72d958))

## [2.4.0-develop.9](https://github.com/cheqd/studio/compare/2.4.0-develop.8...2.4.0-develop.9) (2023-07-11)

### Bug Fixes

* Add policies to Verification API [DEV-2951] ([#294](https://github.com/cheqd/studio/issues/294))
    ([d3c6ea9](https://github.com/cheqd/studio/commit/d3c6ea91a6319ab8ba7b1bfd65b9c553063624e8))

## [2.4.0-develop.8](https://github.com/cheqd/studio/compare/2.4.0-develop.7...2.4.0-develop.8) (2023-07-09)

### Features

* Add Default role assigning while creating and account or signing in [DEV-2905]
    ([#286](https://github.com/cheqd/studio/issues/286))
    ([c99bed2](https://github.com/cheqd/studio/commit/c99bed205cd2821e5ff14d76a4f78f160faeb967))

## [2.4.0-develop.7](https://github.com/cheqd/studio/compare/2.4.0-develop.6...2.4.0-develop.7) (2023-07-07)

### Features

* Add verify presentation API and update StatusList APIs [DEV-2811] & [DEV-2669]
    ([#265](https://github.com/cheqd/studio/issues/265))
    ([4e43430](https://github.com/cheqd/studio/commit/4e43430c221a5e6029f446a6a6bca1617745ab53))

## [2.4.0-develop.6](https://github.com/cheqd/studio/compare/2.4.0-develop.5...2.4.0-develop.6) (2023-07-06)

## [2.4.0-develop.5](https://github.com/cheqd/studio/compare/2.4.0-develop.4...2.4.0-develop.5) (2023-07-03)

## [2.4.1](https://github.com/cheqd/studio/compare/2.4.0...2.4.1) (2023-06-30)

### Bug Fixes

* Fix building image for release
    ([2352114](https://github.com/cheqd/studio/commit/2352114e191499ffbc37e456ab8539c2f7fbbcb3))

## [2.4.0](https://github.com/cheqd/studio/compare/2.3.1...2.4.0) (2023-06-29)

### Features

* Add "authenticated" user roles and permissions, and amend API definitions [DEV-2684]
    ([#267](https://github.com/cheqd/studio/issues/267))
    ([2a6b30f](https://github.com/cheqd/studio/commit/2a6b30f93dba29f1738f298e535303437a9a1971))

### Bug Fixes

* Fix bug where studio expects config variables with authentication and external DB disabled [DEV-2843]
    ([#276](https://github.com/cheqd/studio/issues/276))
    ([4008bdf](https://github.com/cheqd/studio/commit/4008bdfcc0e372af4b31a914e121c561da3ed63c))
* Fix for the order of auth handlers ([#275](https://github.com/cheqd/studio/issues/275))
    ([6d3bb77](https://github.com/cheqd/studio/commit/6d3bb778c7e9884e66058941431da9a898025333))
* Fix local storage instantiating ([#269](https://github.com/cheqd/studio/issues/269))
    ([6ec820f](https://github.com/cheqd/studio/commit/6ec820f83c6d1c9b0a34e0bde10bcec25a51c5ef))

## [2.4.0-develop.4](https://github.com/cheqd/studio/compare/2.4.0-develop.3...2.4.0-develop.4) (2023-06-28)

## [2.4.0-develop.3](https://github.com/cheqd/studio/compare/2.4.0-develop.2...2.4.0-develop.3) (2023-06-27)

### Bug Fixes

* Fix bug where studio expects config variables with authentication and external DB disabled [DEV-2843]
    ([#276](https://github.com/cheqd/studio/issues/276))
    ([4008bdf](https://github.com/cheqd/studio/commit/4008bdfcc0e372af4b31a914e121c561da3ed63c))

## [2.4.0-develop.2](https://github.com/cheqd/studio/compare/2.4.0-develop.1...2.4.0-develop.2) (2023-06-26)

### Bug Fixes

* Fix for the order of auth handlers ([#275](https://github.com/cheqd/studio/issues/275))
    ([6d3bb77](https://github.com/cheqd/studio/commit/6d3bb778c7e9884e66058941431da9a898025333))

## [2.4.0-develop.1](https://github.com/cheqd/studio/compare/2.3.2-develop.2...2.4.0-develop.1) (2023-06-26)

### Features

* Add "authenticated" user roles and permissions, and amend API definitions [DEV-2684]
    ([#267](https://github.com/cheqd/studio/issues/267))
    ([2a6b30f](https://github.com/cheqd/studio/commit/2a6b30f93dba29f1738f298e535303437a9a1971))

## [2.3.2-develop.2](https://github.com/cheqd/studio/compare/2.3.2-develop.1...2.3.2-develop.2) (2023-06-24)

### Bug Fixes

* Fix local storage instantiating ([#269](https://github.com/cheqd/studio/issues/269))
    ([6ec820f](https://github.com/cheqd/studio/commit/6ec820f83c6d1c9b0a34e0bde10bcec25a51c5ef))

## [2.3.2-develop.1](https://github.com/cheqd/studio/compare/2.3.1...2.3.2-develop.1) (2023-06-22)

## [2.3.1](https://github.com/cheqd/studio/compare/2.3.0...2.3.1) (2023-06-22)

## [2.3.0](https://github.com/cheqd/studio/compare/2.2.0...2.3.0) (2023-06-13)

### Features

* Add API guarding [DEV-2621] ([#249](https://github.com/cheqd/studio/issues/249))
    ([3706b4c](https://github.com/cheqd/studio/commit/3706b4c63006be4282cfeed530c2d15f44da4164)), closes
    [#2](https://github.com/cheqd/studio/issues/2)
* Add credentialSchema attribute ([#262](https://github.com/cheqd/studio/issues/262))
    ([0e4268a](https://github.com/cheqd/studio/commit/0e4268aaf70f85d803512177d59b28db4f7cff9d))
* Add support issue verify & revoke credentials [DEV-2669]
    ([#255](https://github.com/cheqd/studio/issues/255))
    ([c69df47](https://github.com/cheqd/studio/commit/c69df47960ad6f8e7716215c6a05c7611e0b668e))

### Bug Fixes

* Copy static files to the dist while building ([#253](https://github.com/cheqd/studio/issues/253))
    ([4f076c0](https://github.com/cheqd/studio/commit/4f076c0f62bd8ee6e32f1e97bf6c8b724ff3393f))
* Fix static files copying ([#254](https://github.com/cheqd/studio/issues/254))
    ([1ea85d3](https://github.com/cheqd/studio/commit/1ea85d3f1d1cb290a8304269da1ba8a6219572e9))
* Move custom_button.js script into static root ([#261](https://github.com/cheqd/studio/issues/261))
    ([8544020](https://github.com/cheqd/studio/commit/8544020c586c147bf64824665bbba4d4eba9a991))
* One more attempt to fix static files ([#260](https://github.com/cheqd/studio/issues/260))
    ([abaed7a](https://github.com/cheqd/studio/commit/abaed7a7c2d7d2a18ecfe8bfcc77bb4647b3efe6))
* Static files for swagger ([#259](https://github.com/cheqd/studio/issues/259))
    ([a1fe566](https://github.com/cheqd/studio/commit/a1fe566c42ede1cd8bc08a9b8f142f35b153f7b6))

## [2.2.0](https://github.com/cheqd/studio/compare/2.1.1...2.2.0) (2023-06-08)

### Features

* Implement USE_EXTERNAL_DB toggle [DEV 2630] ([#233](https://github.com/cheqd/studio/issues/233))
    ([a023242](https://github.com/cheqd/studio/commit/a02324284de8882447a1eb7c2c246d1f6e3a40b9))

### Bug Fixes

* External db toggle panic ([#248](https://github.com/cheqd/studio/issues/248))
    ([a33cd25](https://github.com/cheqd/studio/commit/a33cd25b7aa17972afd83c64937ed571f4bf1e2b))

## [2.1.1](https://github.com/cheqd/studio/compare/2.1.0...2.1.1) (2023-06-05)

### Bug Fixes

* Get string env variables back ([#246](https://github.com/cheqd/studio/issues/246))
    ([1f6439b](https://github.com/cheqd/studio/commit/1f6439b5a3777725c2866d6653dc5842a74926bf))
* Restructure environment variables / configuration parameters [DEV-2758]
    ([#240](https://github.com/cheqd/studio/issues/240))
    ([b206958](https://github.com/cheqd/studio/commit/b20695851e2c3b4d16cfd22c59dfdfe4123e333b))

## [2.1.0](https://github.com/cheqd/studio/compare/2.0.0...2.1.0) (2023-06-01)

### Features

* [DEV-2619] Create workspace with frontend and backend packages
    ([#212](https://github.com/cheqd/studio/issues/212))
    ([08e6a45](https://github.com/cheqd/studio/commit/08e6a45e79243691879304fc061917a0458daacb)), closes
    [#211](https://github.com/cheqd/studio/issues/211)
    [#194](https://github.com/cheqd/studio/issues/194)
    [#193](https://github.com/cheqd/studio/issues/193)
* Add auth toggle && missing api's ([#234](https://github.com/cheqd/studio/issues/234))
    ([5c44288](https://github.com/cheqd/studio/commit/5c44288dd3726d5f38828126641d1476f9d0a897))
* Add verida connector ([#227](https://github.com/cheqd/studio/issues/227))
    ([c1ac128](https://github.com/cheqd/studio/commit/c1ac128220f45d98530913a8fbd89c30f88083d1))
* Switch back to backend only, split front-end to own repo [DEV-2665]
    ([#221](https://github.com/cheqd/studio/issues/221))
    ([168608a](https://github.com/cheqd/studio/commit/168608a67dc53bbb598e805db4d67bb65b12f06a))
* Update .envs ([#238](https://github.com/cheqd/studio/issues/238))
    ([ce0e57b](https://github.com/cheqd/studio/commit/ce0e57baad5712c879f88a548d2f08c4d6c010d7))
* Update refactor verida
    ([6194a28](https://github.com/cheqd/studio/commit/6194a28a6e131f123598b70019ccff968115454d))

### Bug Fixes

* Dockerfile command
    ([5d4defb](https://github.com/cheqd/studio/commit/5d4defb19b21c11b21b38453a49a1b282fd20bfc))
* Dockerfile permission && credential verification [CU-85zt6ng2p]
    ([#239](https://github.com/cheqd/studio/issues/239))
    ([45bb6d7](https://github.com/cheqd/studio/commit/45bb6d785a6552bfdee51124d0ca8d71f2e51c9a))
* Jsonld credentials ([#236](https://github.com/cheqd/studio/issues/236))
    ([c56a0a0](https://github.com/cheqd/studio/commit/c56a0a07cfcb4999cf0e40094dfe58b0a1b16712))
* Minor issues && swagger ([#235](https://github.com/cheqd/studio/issues/235))
    ([51d2790](https://github.com/cheqd/studio/commit/51d2790712b7470e46dceb97743da5e2ed5c2420))
* Update Dockerfile variables and Swagger generation ([#228](https://github.com/cheqd/studio/issues/228))
    ([f659754](https://github.com/cheqd/studio/commit/f659754bc0930d5118fac0e9d26d0f34f9fbae14))
* Get string env variables back ([#246](https://github.com/cheqd/studio/issues/246))
    ([1f6439b](https://github.com/cheqd/studio/commit/1f6439b5a3777725c2866d6653dc5842a74926bf))

## [2.1.0-develop.14](https://github.com/cheqd/studio/compare/2.1.0-develop.13...2.1.0-develop.14) (2023-06-05)

### Bug Fixes

* Restructure environment variables / configuration parameters [DEV-2758]
    ([#240](https://github.com/cheqd/studio/issues/240))
    ([b206958](https://github.com/cheqd/studio/commit/b20695851e2c3b4d16cfd22c59dfdfe4123e333b))

## [2.1.0-develop.13](https://github.com/cheqd/studio/compare/2.1.0-develop.12...2.1.0-develop.13) (2023-06-01)

### Bug Fixes

* Dockerfile permission && credential verification [CU-85zt6ng2p]
    ([#239](https://github.com/cheqd/studio/issues/239))
    ([45bb6d7](https://github.com/cheqd/studio/commit/45bb6d785a6552bfdee51124d0ca8d71f2e51c9a))

## [2.1.0-develop.12](https://github.com/cheqd/studio/compare/2.1.0-develop.11...2.1.0-develop.12) (2023-05-31)

## [2.1.0-develop.11](https://github.com/cheqd/studio/compare/2.1.0-develop.10...2.1.0-develop.11) (2023-05-31)

### Features

* Update .envs ([#238](https://github.com/cheqd/studio/issues/238))
    ([ce0e57b](https://github.com/cheqd/studio/commit/ce0e57baad5712c879f88a548d2f08c4d6c010d7))

## [2.1.0-develop.10](https://github.com/cheqd/studio/compare/2.1.0-develop.9...2.1.0-develop.10) (2023-05-31)

### Bug Fixes

* Jsonld credentials ([#236](https://github.com/cheqd/studio/issues/236))
    ([c56a0a0](https://github.com/cheqd/studio/commit/c56a0a07cfcb4999cf0e40094dfe58b0a1b16712))

## [2.1.0-develop.9](https://github.com/cheqd/studio/compare/2.1.0-develop.8...2.1.0-develop.9) (2023-05-30)

### Bug Fixes

* Minor issues && swagger ([#235](https://github.com/cheqd/studio/issues/235))
    ([51d2790](https://github.com/cheqd/studio/commit/51d2790712b7470e46dceb97743da5e2ed5c2420))

## [2.1.0-develop.8](https://github.com/cheqd/studio/compare/2.1.0-develop.7...2.1.0-develop.8) (2023-05-30)

### Features

* Add auth toggle && missing api's ([#234](https://github.com/cheqd/studio/issues/234))
    ([5c44288](https://github.com/cheqd/studio/commit/5c44288dd3726d5f38828126641d1476f9d0a897))

## [2.1.0-develop.7](https://github.com/cheqd/studio/compare/2.1.0-develop.6...2.1.0-develop.7) (2023-05-26)

### Features

* Update refactor verida
    ([6194a28](https://github.com/cheqd/studio/commit/6194a28a6e131f123598b70019ccff968115454d))

## [2.1.0-develop.6](https://github.com/cheqd/studio/compare/2.1.0-develop.5...2.1.0-develop.6) (2023-05-25)

### Bug Fixes

* Update Dockerfile variables and Swagger generation ([#228](https://github.com/cheqd/studio/issues/228))
    ([f659754](https://github.com/cheqd/studio/commit/f659754bc0930d5118fac0e9d26d0f34f9fbae14))

## [2.1.0-develop.5](https://github.com/cheqd/studio/compare/2.1.0-develop.4...2.1.0-develop.5) (2023-05-25)

### Features

* Add verida connector ([#227](https://github.com/cheqd/studio/issues/227))
    ([c1ac128](https://github.com/cheqd/studio/commit/c1ac128220f45d98530913a8fbd89c30f88083d1))

## [2.1.0-develop.4](https://github.com/cheqd/studio/compare/2.1.0-develop.3...2.1.0-develop.4) (2023-05-25)

### Bug Fixes

* Dockerfile command
    ([5d4defb](https://github.com/cheqd/studio/commit/5d4defb19b21c11b21b38453a49a1b282fd20bfc))

## [2.1.0-develop.3](https://github.com/cheqd/studio/compare/2.1.0-develop.2...2.1.0-develop.3) (2023-05-25)

## [2.1.0-develop.2](https://github.com/cheqd/studio/compare/2.1.0-develop.1...2.1.0-develop.2) (2023-05-24)

### Features

* Switch back to backend only, split front-end to own repo [DEV-2665]
    ([#221](https://github.com/cheqd/studio/issues/221))
    ([168608a](https://github.com/cheqd/studio/commit/168608a67dc53bbb598e805db4d67bb65b12f06a))

## [2.1.0-develop.1](https://github.com/cheqd/studio/compare/2.0.0...2.1.0-develop.1) (2023-05-24)

### Features

* [DEV-2619] Create workspace with frontend and backend packages
    ([#212](https://github.com/cheqd/studio/issues/212))
    ([08e6a45](https://github.com/cheqd/studio/commit/08e6a45e79243691879304fc061917a0458daacb)), closes
    [#211](https://github.com/cheqd/studio/issues/211)
    [#194](https://github.com/cheqd/studio/issues/194)
    [#193](https://github.com/cheqd/studio/issues/193)

## [2.0.0](https://github.com/cheqd/studio/compare/1.5.1...2.0.0) (2023-04-03)

### ⚠ BREAKING CHANGES

* Add Microservice (#181)

### Features

* Add Microservice ([#181](https://github.com/cheqd/studio/issues/181))
    ([b08d460](https://github.com/cheqd/studio/commit/b08d46050ea7d4b8ab0ea928bd1b06864a5db7ee))
* Add swagger ([#189](https://github.com/cheqd/studio/issues/189))
    ([3c3ef1b](https://github.com/cheqd/studio/commit/3c3ef1b06b111169730e61beddf7174b5eabc4ae))

## [2.0.0-develop.3](https://github.com/cheqd/studio/compare/2.0.0-develop.2...2.0.0-develop.3) (2023-04-03)

## [2.0.0-develop.2](https://github.com/cheqd/studio/compare/2.0.0-develop.1...2.0.0-develop.2) (2023-03-22)

### Features

* Add swagger ([#189](https://github.com/cheqd/studio/issues/189))
    ([3c3ef1b](https://github.com/cheqd/studio/commit/3c3ef1b06b111169730e61beddf7174b5eabc4ae))

## [2.0.0-develop.1](https://github.com/cheqd/studio/compare/1.5.1-develop.1...2.0.0-develop.1) (2023-03-17)

### ⚠ BREAKING CHANGES

* Add Microservice (#181)

### Features

* Add Microservice ([#181](https://github.com/cheqd/studio/issues/181))
    ([b08d460](https://github.com/cheqd/studio/commit/b08d46050ea7d4b8ab0ea928bd1b06864a5db7ee))

## [1.5.1-develop.1](https://github.com/cheqd/studio/compare/1.5.0...1.5.1-develop.1) (2023-03-17)

## [1.5.1](https://github.com/cheqd/studio/compare/1.5.0...1.5.1) (2023-03-17)

## [1.5.0](https://github.com/cheqd/studio/compare/1.4.4...1.5.0) (2023-03-17)

### Features

* Add Express router ([#175](https://github.com/cheqd/studio/issues/175))
    ([4b4f01e](https://github.com/cheqd/studio/commit/4b4f01e9395dd6d15e073dc6496de08c6797098e))
* Update refactor code ([#177](https://github.com/cheqd/studio/issues/177))
    ([fed4b28](https://github.com/cheqd/studio/commit/fed4b283daa065f3bc11b70d9070819238de09db))

## [1.5.0-develop.4](https://github.com/cheqd/studio/compare/1.5.0-develop.3...1.5.0-develop.4) (2023-03-17)

## [1.5.0-develop.3](https://github.com/cheqd/studio/compare/1.5.0-develop.2...1.5.0-develop.3) (2023-03-17)

### Features

* Update refactor code ([#177](https://github.com/cheqd/studio/issues/177))
    ([fed4b28](https://github.com/cheqd/studio/commit/fed4b283daa065f3bc11b70d9070819238de09db))

## [1.5.0-develop.2](https://github.com/cheqd/studio/compare/1.5.0-develop.1...1.5.0-develop.2) (2023-03-16)

## [1.5.0-develop.1](https://github.com/cheqd/studio/compare/1.4.5-develop.2...1.5.0-develop.1) (2023-03-16)

### Features

* Add Express router ([#175](https://github.com/cheqd/studio/issues/175))
    ([4b4f01e](https://github.com/cheqd/studio/commit/4b4f01e9395dd6d15e073dc6496de08c6797098e))

## [1.4.5-develop.2](https://github.com/cheqd/studio/compare/1.4.5-develop.1...1.4.5-develop.2) (2023-02-10)

## [1.4.5-develop.1](https://github.com/cheqd/studio/compare/1.4.4...1.4.5-develop.1) (2023-02-08)

## [1.4.4](https://github.com/cheqd/studio/compare/1.4.3...1.4.4) (2022-12-14)

## [1.4.3](https://github.com/cheqd/studio/compare/1.4.2...1.4.3) (2022-11-17)

### Bug Fixes

* Add Logos as resources in Webpage and Ticket ([#105](https://github.com/cheqd/studio/issues/105))
    ([f140684](https://github.com/cheqd/studio/commit/f140684faadf328a915d53b1127335ce00e81ad8))

## [1.4.2](https://github.com/cheqd/studio/compare/1.4.1...1.4.2) (2022-11-16)

## [1.4.1](https://github.com/cheqd/studio/compare/1.4.0...1.4.1) (2022-11-16)

### Bug Fixes

* Logo url ([0aad2fb](https://github.com/cheqd/studio/commit/0aad2fb9f2dad91f146352ceb2d4554c15f617d6))
* Logo url ([#103](https://github.com/cheqd/studio/issues/103))
    ([2fa9496](https://github.com/cheqd/studio/commit/2fa949610268fcab1177ac5a2e18d35d6b407d7d))

## [1.4.0](https://github.com/cheqd/studio/compare/1.3.0...1.4.0) (2022-11-16)

### Features

* Add onLedger Resources
    ([a2030d5](https://github.com/cheqd/studio/commit/a2030d500b7274f2e96f8467325f1c8b69be6b63))
* Add onLedger Resources ([#102](https://github.com/cheqd/studio/issues/102))
    ([0800f90](https://github.com/cheqd/studio/commit/0800f90a5050e766459ad10a4b587266c676d11e))

## [1.3.0](https://github.com/cheqd/studio/compare/1.2.0...1.3.0) (2022-11-15)

### Features

* Remove social account for ticketCredential [DEV-1921]
    ([#100](https://github.com/cheqd/studio/issues/100))
    ([6d9cc66](https://github.com/cheqd/studio/commit/6d9cc66490c2bf49186d0c62c3b02fbd3917f83f))

## [1.2.0](https://github.com/cheqd/studio/compare/1.1.5...1.2.0) (2022-11-11)

### Features

* Add support for Person + Event credentials [DEV-1918] ([#86](https://github.com/cheqd/studio/issues/86))
    ([55c52c8](https://github.com/cheqd/studio/commit/55c52c89f59f12c3a30302acc0a149f8b21d1221))

## [1.1.5](https://github.com/cheqd/studio/compare/1.1.4...1.1.5) (2022-11-09)

## [1.1.4](https://github.com/cheqd/studio/compare/1.1.3...1.1.4) (2022-10-27)

### Bug Fixes

* **deploy:** Added node module resolution
    ([74234bb](https://github.com/cheqd/studio/commit/74234bbccba5a97864ae624a8b0758a9453b26e0))
* **deps:** Refactor deriving from bumps
    ([1fbcbfc](https://github.com/cheqd/studio/commit/1fbcbfc053842f8f451f6ebe0fab10b2053f18ca))

## [1.1.3](https://github.com/cheqd/studio/compare/1.1.2...1.1.3) (2022-10-14)

### Bug Fixes

* Environment variables issue [DEV-1806] ([#61](https://github.com/cheqd/studio/issues/61))
    ([9ea70f4](https://github.com/cheqd/studio/commit/9ea70f414f3f135e61207a24bab4f042d516575c))

## [1.1.2](https://github.com/cheqd/studio/compare/1.1.1...1.1.2) (2022-10-12)

### Bug Fixes

* **deps:** Bump eslint from 8.24.0 to 8.25.0
    ([d77a4b3](https://github.com/cheqd/studio/commit/d77a4b369bed844b7b17c014893953e3167030b5))

## [1.1.1](https://github.com/cheqd/studio/compare/1.1.0...1.1.1) (2022-10-12)

### Bug Fixes

* **deps:** Bump node from 16-alpine to 17-alpine
    ([bbb0547](https://github.com/cheqd/studio/commit/bbb0547cbf990b75330d05df55f2a5159370426d))
* **deps:** Bump node from 16-alpine to 17-alpine ([#60](https://github.com/cheqd/studio/issues/60))
    ([49d5dcd](https://github.com/cheqd/studio/commit/49d5dcd7b77a4dd822fa0ebd9ff061874b599696))

## [1.1.0](https://github.com/cheqd/studio/compare/1.0.0...1.1.0) (2022-10-07)

### Features

* Update build, publish, deploy system [DEV-1805] ([#38](https://github.com/cheqd/studio/issues/38))
    ([107da68](https://github.com/cheqd/studio/commit/107da68711f06e738f43d977227a610ace434bc5))
