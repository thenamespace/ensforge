import { SetupModule } from "devnet/effect"
import * as Effect from "effect/Effect"
import { toFunctionSelector } from "viem"

import * as Accounts from "../../Accounts.ts"
import type * as DevnetContracts from "../../DevnetContracts.ts"
import * as Artifact from "../Artifact.ts"
import type { Factory } from "../factory.ts"
import { sourceInputs } from "../inputs.ts"
import { ensV1 } from "./ensV1/module.ts"

/**
 * The image of the avatar token's tokens.
 */
export const avatarImage = "https://ensforge.com/nft.png"

/**
 * One instance of each behaviour mock that needs no per-name setup: misbehaving resolvers and registries, wallets,
 * ERC-1155 receivers and ERC-20 tokens with broken returns. Fixtures that need a configured or name-bound mock deploy
 * their own from the same artifacts.
 */
export const mocks: Factory<"mocks", {}, DevnetContracts.Mocks, {}, "ensV1", unknown, unknown> = SetupModule.define()({
  name: "mocks",
  identifier: "ensforge/mocks",
  version: "1",
  dependsOn: [ensV1.ref],
  inputs: sourceInputs(
    new URL("./mocks.ts", import.meta.url),
    new URL("../Artifact.ts", import.meta.url),
    new URL("../../Accounts.ts", import.meta.url),
    new URL("../deployer.ts", import.meta.url)
  ),
  setup: Effect.fnUntraced(function*(ctx) {
    const { nameWrapper, offchainDnsResolver } = ctx.modules.ensV1
    const deploy = (label: string, name: string, args?: ReadonlyArray<unknown>) =>
      Artifact.deploy(ctx, { label: `mocks.${label}`, name: `mocks/${name}`, args })

    const resolvers = {
      shapeshift: yield* deploy("shapeshiftResolver", "DummyShapeshiftResolver"),
      offchain: yield* deploy("offchainResolver", "MockOffchainResolver"),
      extendedDns: yield* deploy("extendedDnsResolver", "DummyExtendedDNSSECResolver"),
      legacyText: yield* deploy("legacyTextResolver", "DummyLegacyTextResolver"),
      nonCcipAware: yield* deploy("nonCcipAwareResolver", "DummyNonCCIPAwareResolver", [offchainDnsResolver.address]),
      // Refuses writes the ways an ERC-7884 or ERC-5559 resolver does; tests pick the mode.
      offchainWriter: yield* deploy("offchainWriteResolver", "OffchainWriteResolver"),
      gateway: yield* deploy("gatewayResolver", "GatewayResolver"),
      // ERC-7884 against the gateways' database. CREATE, so the deployer owns it and sets its URL.
      offchainDatabase: yield* Artifact.deploy(ctx, {
        label: "mocks.offchainDatabaseResolver",
        name: "mocks/OffchainDatabaseResolver",
        args: [Accounts.gatewaySigner.address],
        salt: "none"
      })
    }
    const revertingRegistry = yield* deploy("revertingRegistry", "MockRevertingRegistry")

    // A reverting call (`supportsInterface`, `owner()`), a gas burner and a returndata bomb.
    const hostile = {
      revert: yield* deploy("hostile.revert", "HostileContract"),
      burnGas: yield* deploy("hostile.burnGas", "HostileContract"),
      returnLarge: yield* deploy("hostile.returnLarge", "HostileContract")
    }
    yield* ctx.write(hostile.burnGas, "setMode", [1])
    yield* ctx.write(hostile.returnLarge, "setMode", [2])

    // A token for NFT avatars, whose metadata is a `data:` URL with an image.
    const avatarToken = yield* deploy("avatarToken", "AvatarToken")
    yield* ctx.write(avatarToken, "setMetadata", [
      `data:application/json;base64,${Buffer.from(JSON.stringify({ image: avatarImage })).toString("base64")}`
    ])

    const erc1155Received = toFunctionSelector("onERC1155Received(address,address,uint256,uint256,bytes)")
    const erc1155BatchReceived = toFunctionSelector("onERC1155BatchReceived(address,address,uint256[],uint256[],bytes)")
    const wallets = {
      smartContractWallet: yield* deploy("smartContractWallet", "MockSmartContractWallet", [Accounts.user.address]),
      erc6492WalletFactory: yield* deploy("erc6492WalletFactory", "MockERC6492WalletFactory"),
      ownable: yield* deploy("ownable", "MockOwnable", [Accounts.user.address]),
      // Names `user2` its ContractNamer, without `owner()`.
      contractNamer: yield* deploy("contractNamer", "MockContractNamer", [Accounts.user2.address]),
      erc1155Receiver: yield* deploy("erc1155Receiver", "ERC1155ReceiverMock", [
        erc1155Received,
        false,
        erc1155BatchReceived,
        false
      ]),
      erc1155Rejecter: yield* deploy("erc1155Rejecter", "ERC1155ReceiverMock", [
        erc1155Received,
        true,
        erc1155BatchReceived,
        true
      ]),
      nameGriefer: yield* deploy("nameGriefer", "NameGriefer", [nameWrapper.address])
    }

    const tokens = {
      blacklist: yield* deploy("blacklistToken", "MockERC20Blacklist"),
      voidReturn: yield* deploy("voidReturnToken", "MockERC20VoidReturn"),
      falseReturn: yield* deploy("falseReturnToken", "MockERC20FalseReturn")
    }

    const contracts: DevnetContracts.Mocks = { resolvers, revertingRegistry, hostile, avatarToken, wallets, tokens }

    return contracts
  })
})
