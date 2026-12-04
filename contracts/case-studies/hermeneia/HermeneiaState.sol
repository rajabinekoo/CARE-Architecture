// SPDX-License-Identifier: AGPL-3.0
pragma solidity 0.8.28;

import {ICollection} from "./interfaces/ICollection.sol";

/// @notice SS: owns versioned collection registry and two independent replay datasets.
/// @dev Operational writes are RK-only. This is a trusted-module policy, not a delegatecall sandbox.
contract HermeneiaState {
    error UnauthorizedWriter();
    error InvalidImplementation();
    error InvalidCollection();
    error AlreadyRegistered();
    error Replay();

    address public immutable kernel;
    uint256 public latestImplementationVersion;
    mapping(uint256 => address) public implementationOf;
    mapping(address => uint256) public collectionVersion;
    mapping(address => mapping(uint256 => bool)) public isVoucherBurned;
    mapping(address => mapping(uint256 => bool)) public isMintAuthorizationUsed;

    event ImplementationStored(uint256 indexed version, address indexed implementation);
    event CollectionStored(address indexed collection, uint256 indexed version);
    event NonceConsumed(address indexed collection, uint256 indexed nonce, bool indexed marketplace);

    constructor(address kernel_) {
        if (kernel_.code.length == 0) revert UnauthorizedWriter();
        kernel = kernel_;
    }

    modifier onlyKernel() {
        if (msg.sender != kernel) revert UnauthorizedWriter();
        _;
    }

    function registerImplementation(address implementation) external onlyKernel returns (uint256 version) {
        if (implementation.code.length == 0) revert InvalidImplementation();
        version = ++latestImplementationVersion;
        implementationOf[version] = implementation;
        emit ImplementationStored(version, implementation);
    }

    function registerCollection(address collection, uint256 version) external onlyKernel {
        if (collectionVersion[collection] != 0) revert AlreadyRegistered();
        if (implementationOf[version] == address(0) || collection.code.length == 0 ||
            ICollection(collection).getRuntimeKernel() != kernel) revert InvalidCollection();
        collectionVersion[collection] = version;
        emit CollectionStored(collection, version);
    }

    function isRegisteredCollection(address collection) external view returns (bool) {
        return collectionVersion[collection] != 0;
    }

    function burnVoucher(address collection, uint256 nonce) external onlyKernel {
        if (collection.code.length == 0) revert InvalidCollection();
        if (isVoucherBurned[collection][nonce]) revert Replay();
        isVoucherBurned[collection][nonce] = true;
        emit NonceConsumed(collection, nonce, true);
    }

    function useMintAuthorization(address collection, uint256 nonce) external onlyKernel {
        if (collection.code.length == 0) revert InvalidCollection();
        if (isMintAuthorizationUsed[collection][nonce]) revert Replay();
        isMintAuthorizationUsed[collection][nonce] = true;
        emit NonceConsumed(collection, nonce, false);
    }
}
