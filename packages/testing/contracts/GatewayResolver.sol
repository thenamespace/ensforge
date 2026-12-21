// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

/// @notice An ENSIP-10 resolver that answers every query through an EIP-3668 gateway. It stands in for ENS's L2
/// reverse resolvers (`<coinType>.reverse`), which read an L2 reverse registrar through a verifying gateway, so tests
/// can serve L2 primary names from an in-process gateway. Point a name at it and set the gateway with `setUrl`.
/// Without a signer it returns the gateway's answer as it is. With one (`setSigner`), the answer must be
/// `abi.encode(result, expires, signature)` signed as ENS's OffchainResolver checks it, and anything else reverts
/// `InvalidProof()`, as the L2 reverse resolvers' verifier rejects a proof of L2 state.
contract GatewayResolver {
    error OffchainLookup(
        address sender,
        string[] urls,
        bytes callData,
        bytes4 callbackFunction,
        bytes extraData
    );
    error InvalidProof();

    string private _url;
    address private _signer;

    function setUrl(string calldata url) external {
        _url = url;
    }

    function setSigner(address signer) external {
        _signer = signer;
    }

    function supportsInterface(bytes4 interfaceId) external pure returns (bool) {
        // ERC-165 and ENSIP-10 `IExtendedResolver`.
        return interfaceId == 0x01ffc9a7 || interfaceId == 0x9061b923;
    }

    /// @notice The gateway receives this call's own calldata, `resolve(name, data)`, and the callback gets it back.
    function resolve(bytes calldata, bytes calldata) external view returns (bytes memory) {
        string[] memory urls = new string[](1);
        urls[0] = _url;
        revert OffchainLookup(address(this), urls, msg.data, this.resolveCallback.selector, msg.data);
    }

    function resolveCallback(
        bytes calldata response,
        bytes calldata request
    ) external view returns (bytes memory) {
        if (_signer == address(0)) return response;

        (bytes memory result, uint64 expires, bytes memory signature) = abi.decode(response, (bytes, uint64, bytes));
        bytes32 hash = keccak256(
            abi.encodePacked(hex"1900", address(this), expires, keccak256(request), keccak256(result))
        );
        if (signature.length != 65 || expires < block.timestamp) revert InvalidProof();

        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := mload(add(signature, 32))
            s := mload(add(signature, 64))
            v := byte(0, mload(add(signature, 96)))
        }
        if (ecrecover(hash, v, r, s) != _signer) revert InvalidProof();

        return result;
    }
}
