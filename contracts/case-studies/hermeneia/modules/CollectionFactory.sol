// SPDX-License-Identifier: AGPL-3.0
pragma solidity 0.8.28;

import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";

import {HermeneiaCollection} from "../services/Collection.sol";
import {HermeneiaObservation as ObservationHub} from "../libraries/HermeneiaObservation.sol";
import {HermeneiaModule} from "../HermeneiaModule.sol";
import {HermeneiaState} from "../HermeneiaState.sol";

contract HermeneiaFactory is HermeneiaModule {
    constructor(HermeneiaState state_) HermeneiaModule(state_) {}

    error Forbidden();
    error InvalidAddress();
    error InvalidImplementation();
    error UnknownVersion(uint256 version);

    bytes32 internal constant IMPLEMENTATION_REGISTERED =
        keccak256("ImplementationRegistered");
    bytes32 internal constant COLLECTION_CREATED =
        keccak256("CollectionCreated");

    function registerImplementation(
        address implementation
    ) external returns (uint256 version) {
        if (msg.sender != _policy().administrator()) {
            revert Forbidden();
        }

        if (implementation.code.length == 0) {
            revert InvalidImplementation();
        }

        version = sharedState.registerImplementation(implementation);

        ObservationHub.internalEmitEvent(
            IMPLEMENTATION_REGISTERED,
            abi.encode(version, implementation)
        );
    }

    function createCollection(
        uint256 version,
        address admin,
        string calldata baseUri,
        bytes32 userSalt
    ) external returns (address collection) {
        if (admin == address(0)) {
            revert InvalidAddress();
        }

        address implementation = sharedState.implementationOf(
            version
        );

        if (implementation == address(0)) {
            revert UnknownVersion(version);
        }

        bytes32 salt = _deriveSalt(version, msg.sender, admin, userSalt);

        collection = Clones.cloneDeterministic(implementation, salt);

        HermeneiaCollection(collection).initialize(admin, address(this), baseUri);
        sharedState.registerCollection(collection, version);

        ObservationHub.internalEmitEvent(
            COLLECTION_CREATED,
            abi.encode(collection, admin, msg.sender, version, salt)
        );
    }

    function predictCollectionAddress(
        uint256 version,
        address creator,
        address admin,
        bytes32 userSalt
    ) external view returns (address predicted) {
        if (creator == address(0) || admin == address(0))
            revert InvalidAddress();

        address implementation = sharedState.implementationOf(
            version
        );

        if (implementation == address(0)) {
            revert UnknownVersion(version);
        }

        bytes32 salt = _deriveSalt(version, creator, admin, userSalt);

        predicted = Clones.predictDeterministicAddress(
            implementation,
            salt,
            address(this)
        );
    }

    function _deriveSalt(
        uint256 version,
        address creator,
        address admin,
        bytes32 userSalt
    ) private pure returns (bytes32) {
        return keccak256(abi.encode(version, creator, admin, userSalt));
    }
}
