import * as Effect from "effect/Effect"

import type { Coder } from "./coinType.ts"

// The non-EVM coins address-encoder knows, by coin type, each in a module of its own so that a coin loads only its
// own codec. EVM coin types are not keys, so this module needs nothing of `coinType.ts` at run time and shares no
// chunk with the reads that load it. address-encoder's `./async` entry would do this, but it imports `./coin/${name}` without an extension,
// which neither Node nor bundlers resolve.
const coins: Readonly<Record<string, () => Promise<{ readonly coder: Coder }>>> = {
  0: () => import("./coin/btc.ts"),
  2: () => import("./coin/ltc.ts"),
  3: () => import("./coin/doge.ts"),
  4: () => import("./coin/rdd.ts"),
  5: () => import("./coin/dash.ts"),
  6: () => import("./coin/ppc.ts"),
  7: () => import("./coin/nmc.ts"),
  14: () => import("./coin/via.ts"),
  20: () => import("./coin/dgb.ts"),
  22: () => import("./coin/mona.ts"),
  42: () => import("./coin/dcr.ts"),
  43: () => import("./coin/xem.ts"),
  57: () => import("./coin/sys.ts"),
  61: () => import("./coin/etcLegacy.ts"),
  74: () => import("./coin/icx.ts"),
  77: () => import("./coin/xvg.ts"),
  111: () => import("./coin/ark.ts"),
  118: () => import("./coin/atom.ts"),
  121: () => import("./coin/zen.ts"),
  128: () => import("./coin/xmr.ts"),
  133: () => import("./coin/zec.ts"),
  135: () => import("./coin/steem.ts"),
  136: () => import("./coin/firo.ts"),
  137: () => import("./coin/rbtc.ts"),
  141: () => import("./coin/kmd.ts"),
  144: () => import("./coin/xrp.ts"),
  145: () => import("./coin/bch.ts"),
  148: () => import("./coin/xlm.ts"),
  153: () => import("./coin/btm.ts"),
  156: () => import("./coin/btg.ts"),
  165: () => import("./coin/nano.ts"),
  175: () => import("./coin/rvn.ts"),
  192: () => import("./coin/lcc.ts"),
  195: () => import("./coin/trx.ts"),
  235: () => import("./coin/fio.ts"),
  236: () => import("./coin/bsv.ts"),
  242: () => import("./coin/nim.ts"),
  246: () => import("./coin/ewtLegacy.ts"),
  283: () => import("./coin/algo.ts"),
  291: () => import("./coin/iost.ts"),
  301: () => import("./coin/divi.ts"),
  304: () => import("./coin/iotx.ts"),
  308: () => import("./coin/bts.ts"),
  309: () => import("./coin/ckb.ts"),
  313: () => import("./coin/zil.ts"),
  326: () => import("./coin/mrx.ts"),
  354: () => import("./coin/dot.ts"),
  360: () => import("./coin/vsys.ts"),
  397: () => import("./coin/near.ts"),
  425: () => import("./coin/aion.ts"),
  434: () => import("./coin/ksm.ts"),
  457: () => import("./coin/ae.ts"),
  459: () => import("./coin/kava.ts"),
  461: () => import("./coin/fil.ts"),
  472: () => import("./coin/ar.ts"),
  500: () => import("./coin/thetaLegacy.ts"),
  501: () => import("./coin/sol.ts"),
  508: () => import("./coin/egld.ts"),
  539: () => import("./coin/flow.ts"),
  566: () => import("./coin/iris.ts"),
  570: () => import("./coin/bdx.ts"),
  574: () => import("./coin/vlxLegacy.ts"),
  589: () => import("./coin/tfuel.ts"),
  592: () => import("./coin/grin.ts"),
  700: () => import("./coin/gnoLegacy.ts"),
  784: () => import("./coin/sui.ts"),
  818: () => import("./coin/vet.ts"),
  820: () => import("./coin/cloLegacy.ts"),
  825: () => import("./coin/hive.ts"),
  888: () => import("./coin/neo.ts"),
  889: () => import("./coin/tomoLegacy.ts"),
  913: () => import("./coin/vara.ts"),
  931: () => import("./coin/rune.ts"),
  1001: () => import("./coin/ttLegacy.ts"),
  1007: () => import("./coin/ftmLegacy.ts"),
  1023: () => import("./coin/one.ts"),
  1024: () => import("./coin/ont.ts"),
  1237: () => import("./coin/nostr.ts"),
  1729: () => import("./coin/xtz.ts"),
  1815: () => import("./coin/ada.ts"),
  1991: () => import("./coin/sc.ts"),
  2301: () => import("./coin/qtum.ts"),
  2303: () => import("./coin/gxc.ts"),
  2305: () => import("./coin/ela.ts"),
  2718: () => import("./coin/nas.ts"),
  3030: () => import("./coin/hbar.ts"),
  4218: () => import("./coin/iota.ts"),
  5353: () => import("./coin/hns.ts"),
  5757: () => import("./coin/stx.ts"),
  6060: () => import("./coin/goLegacy.ts"),
  8444: () => import("./coin/xch.ts"),
  8964: () => import("./coin/nuls.ts"),
  9000: () => import("./coin/avax.ts"),
  9004: () => import("./coin/strk.ts"),
  9797: () => import("./coin/nrgLegacy.ts"),
  16754: () => import("./coin/ardr.ts"),
  19167: () => import("./coin/flux.ts"),
  52752: () => import("./coin/celoLegacy.ts"),
  5655640: () => import("./coin/vlx.ts"),
  5718350: () => import("./coin/wan.ts"),
  5741564: () => import("./coin/waves.ts")
}

/**
 * Loads the codec of a non-EVM coin; `undefined` for EVM coins and coins address-encoder does not know.
 *
 * @internal
 */
export const loadCoder = (coinType: bigint): Effect.Effect<Coder | undefined> => {
  const load = coins[String(coinType)]

  return load === undefined ? Effect.succeed(undefined) : Effect.map(Effect.promise(load), (module) => module.coder)
}

/**
 * Loads the codecs of the non-EVM coins among `coinTypes`, each on its own.
 *
 * @internal
 */
export const loadCoders = (coinTypes: ReadonlyArray<bigint>): Effect.Effect<ReadonlyMap<bigint, Coder | undefined>> =>
  Effect.map(
    Effect.forEach(
      coinTypes,
      (coinType) => Effect.map(loadCoder(coinType), (coder) => [coinType, coder] as const),
      { concurrency: "unbounded" }
    ),
    (entries) => new Map(entries)
  )
