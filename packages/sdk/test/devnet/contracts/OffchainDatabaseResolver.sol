// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

/// @notice An ERC-7884 resolver whose records live in a gateway's database, as Blockful's
/// DatabaseResolver (ensip-20-backend) keeps them. Writes revert with `OperationHandledOffchain`: the
/// name's owner signs the EIP-712 message and POSTs it to the gateway. Reads go through EIP-3668, and
/// the gateway signs its answers as ENS's OffchainResolver does. The deployer sets the gateway URL,
/// a CCIP-Read template ending in `/{sender}/{data}.json`.
contract OffchainDatabaseResolver {
    struct DomainData {
        string name;
        string version;
        uint64 chainId;
        address verifyingContract;
    }
    struct MessageData {
        bytes data;
        address sender;
        uint256 expirationTimestamp;
    }

    error OperationHandledOffchain(DomainData sender, string url, MessageData data);
    error OffchainLookup(
        address sender,
        string[] urls,
        bytes callData,
        bytes4 callbackFunction,
        bytes extraData
    );
    error Unauthorized();
    error ResponseExpired();
    error InvalidSignature();

    /// @notice How long a signed write stays valid, in seconds.
    uint256 private constant WRITE_TTL = 600;

    address public immutable owner;
    address public immutable signer;
    string public url;

    constructor(address signer_) {
        owner = msg.sender;
        signer = signer_;
    }

    function setUrl(string calldata url_) external {
        if (msg.sender != owner) revert Unauthorized();
        url = url_;
    }

    function supportsInterface(bytes4 interfaceId) external pure returns (bool) {
        // ERC-165, ENSIP-10 `IExtendedResolver` and ERC-7884's `getOperationHandler`.
        return
            interfaceId == 0x01ffc9a7 ||
            interfaceId == 0x9061b923 ||
            interfaceId == this.getOperationHandler.selector;
    }

    /// @notice Where `encodedFunction`, a record write, is handled: always the gateway's database.
    function getOperationHandler(bytes calldata encodedFunction) external view {
        _handledOffchain(encodedFunction);
    }

    function setText(bytes32, string calldata, string calldata) external view {
        _handledOffchain(msg.data);
    }

    function setAddr(bytes32, address) external view {
        _handledOffchain(msg.data);
    }

    function setAddr(bytes32, uint256, bytes calldata) external view {
        _handledOffchain(msg.data);
    }

    function setContenthash(bytes32, bytes calldata) external view {
        _handledOffchain(msg.data);
    }

    function multicall(bytes[] calldata) external view {
        _handledOffchain(msg.data);
    }

    /// @notice ENSIP-10: `getOperationHandler` through the Universal Resolver, and every read
    /// through the gateway.
    function resolve(bytes calldata name, bytes calldata data) external view returns (bytes memory) {
        if (bytes4(data) == this.getOperationHandler.selector) {
            _handledOffchain(abi.decode(data[4:], (bytes)));
        }

        string[] memory urls = new string[](1);
        urls[0] = url;
        bytes memory callData = abi.encodeCall(this.resolve, (name, data));
        revert OffchainLookup(address(this), urls, callData, this.resolveWithProof.selector, callData);
    }

    /// @notice Checks the gateway's answer: `abi.encode(result, expires, signature)`, signed over
    /// `keccak256(0x1900, this, expires, keccak256(request), keccak256(result))`.
    function resolveWithProof(
        bytes calldata response,
        bytes calldata extraData
    ) external view returns (bytes memory) {
        (bytes memory result, uint64 expires, bytes memory signature) = abi.decode(
            response,
            (bytes, uint64, bytes)
        );
        if (expires < block.timestamp) revert ResponseExpired();

        bytes32 hash = keccak256(
            abi.encodePacked(hex"1900", address(this), expires, keccak256(extraData), keccak256(result))
        );
        if (_recover(hash, signature) != signer) revert InvalidSignature();

        return result;
    }

    function _handledOffchain(bytes memory data) private view {
        revert OperationHandledOffchain(
            DomainData("DatabaseResolver", "1", uint64(block.chainid), address(this)),
            url,
            MessageData(data, msg.sender, block.timestamp + WRITE_TTL)
        );
    }

    function _recover(bytes32 hash, bytes memory signature) private pure returns (address) {
        if (signature.length != 65) return address(0);

        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := mload(add(signature, 32))
            s := mload(add(signature, 64))
            v := byte(0, mload(add(signature, 96)))
        }

        return ecrecover(hash, v, r, s);
    }
}
