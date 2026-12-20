import type { V1 } from "./types.ts"

/**
 * ENSv1 on Ethereum mainnet at ens-contracts v1.7.0, with the DNS contracts redeployed after it, kept for
 * compatibility and migration.
 *
 * Since the ENSv2 cutover, ENSv1 controllers no longer register or renew `.eth` names (the
 * BaseRegistrar belongs to ENSv2's `ETHRenewerV1`) and the NameWrapper has no owner. The controller
 * addresses remain for reading past registrations.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const mainnetV1 = {
  id: "mainnet-v1",
  chainId: 1,
  protocol: "v1",
  status: "legacy",
  contracts: {
    registry: "0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e",
    root: "0xaB528d626EC275E3faD363fF1393A41F581c5897",
    baseRegistrar: "0x57f1887a8BF19b14fC0dF6Fd9B2acc9Af147eA85",
    ethRegistrarController: "0x59E16fcCd424Cc24e280Be16E11Bcd56fb0CE547",
    wrappedEthRegistrarController: "0x253553366Da8546fC250F225fe3d25d0C782303b",
    bulkRenewal: "0xc649947a460B135e6B9a70Ee2FB429aDBB529290",
    priceOracle: "0x7542565191d074cE84fBfA92cAE13AcB84788CA9",
    nameWrapper: "0xD4416b13d2b3a9aBae7AcD5D6C2BbDBE25686401",
    publicResolver: "0xF29100983E058B709F3D539b0c765937B804AC15",
    universalResolver: "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe",
    reverseRegistrar: "0xa58E81fe9b61B5c3fE2AFD33CF304c454AbFc7Cb",
    defaultReverseRegistrar: "0x283F227c4Bd38ecE252C4Ae7ECE650B0e913f1f9",
    defaultReverseResolver: "0xA7d635c8de9a58a228AA69353a1699C7Cc240DCF",
    // Redeployed after v1.7.0 (ens-contracts #583, #585, `staging` at 767cd374). On 2026-12-19 the Root had this
    // registrar as its controller and not 0xB32cB5677a7C971689228EC835800432B339bA2B, which it replaced.
    dnsRegistrar: "0x084462610A20eFbDB686b30fe587ecA0E234D2EF",
    dnssecOracle: "0x668ad4467129d49ECbe6274d95197797C0E262AA",
    offchainDnsResolver: "0xA4A2d86B30896fe5c4f2A7F2Ee0BDE3dbff26924"
  },
  legacyPublicResolvers: [
    "0x231b0Ee14048e9dCcD1d247744d114a4EB5E8E63",
    "0x4976fb03C32e5B8cfe2b6cCB31c09Ba78EBaBa41",
    "0xDaaF96c344f63131acadD0Ea35170E7892d3dfBA"
  ],
  frozenPublicResolvers: [
    "0x226159d592E2b063810a10Ebf6dcbADA94Ed68b8",
    "0x1da022710dF5002339274AaDEe8D58218e9D6AB5",
    "0x5FfC014343cd971B7eb70732021E26C35B744cc4"
  ],
  // `dnsname.ens.eth` named the first on 2026-12-21; ens-contracts records the second, a later build.
  extendedDnsResolvers: [
    "0x238A8F792dFA6033814B18618aD4100654aeef01",
    "0x08769D484a7Cd9c4A98E928D9E270221F3E8578c"
  ],
  provenance: {
    repository: "https://github.com/ensdomains/ens-contracts",
    release: "v1.7.0",
    commit: "9b034936a42f462fc04bc0a929a419ede5e18d59",
    documentation: "https://docs.ens.domains/learn/deployments/"
  }
} as const satisfies V1
