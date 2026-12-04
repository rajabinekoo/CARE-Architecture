// SPDX-License-Identifier: AGPL-3.0
pragma solidity 0.8.28;

import {EIP712Lib} from "../libraries/EIP712Lib.sol";
import {ICollection} from "../interfaces/ICollection.sol";
import {HermeneiaObservation as ObservationHub} from "../libraries/HermeneiaObservation.sol";
import {HermeneiaModule} from "../HermeneiaModule.sol";
import {HermeneiaState} from "../HermeneiaState.sol";
import {CollectionMintAuthorizationLib} from "../libraries/CollectionMintAuthorizationLib.sol";

contract HermeneiaMinting is HermeneiaModule {
    using CollectionMintAuthorizationLib for CollectionMintAuthorizationLib.CollectionMintAuthorization;

    bytes32 internal constant COLLECTION_OWNER_MINTED =
        keccak256("CollectionOwnerMinted");
    string internal constant SIGNING_DOMAIN =
        "Hermeneia-Protocol-Collection-Minting";
    string internal constant SIGNATURE_VERSION = "1";

    error BadRequest(string message);

    constructor(HermeneiaState state_) HermeneiaModule(state_) {}

    function _verifySigner(
        CollectionMintAuthorizationLib.CollectionMintAuthorization calldata authorization,
        bytes calldata signature,
        address expectedSigner
    ) internal view returns (bool) {
        bytes32 domain = EIP712Lib.domainSeparator(
            SIGNING_DOMAIN,
            SIGNATURE_VERSION,
            address(this)
        );

        bytes32 digest = EIP712Lib.typedDataHash(
            domain,
            authorization.structHash()
        );

        return EIP712Lib.recover(digest, signature) == expectedSigner;
    }

    function _validateAuthorization(
        CollectionMintAuthorizationLib.CollectionMintAuthorization calldata authorization,
        bytes calldata signature
    ) internal view {
        if (authorization.expiration < block.timestamp) {
            revert BadRequest("The mint authorization is expired");
        }

        if (authorization.owner == address(0)) {
            revert BadRequest("Invalid owner");
        }

        if (authorization.owner != msg.sender) {
            revert BadRequest("Mint authorization owner mismatch");
        }

        if (
            authorization.collection == address(0) ||
            authorization.collection.code.length == 0
        ) {
            revert BadRequest("Invalid collection");
        }

        if (authorization.tokenId == 0) {
            revert BadRequest("Invalid tokenId");
        }

        if (authorization.quantity == 0) {
            revert BadRequest("Invalid quantity");
        }

        if (
            sharedState.isMintAuthorizationUsed(
                authorization.collection,
                authorization.nonce
            )
        ) {
            revert BadRequest("The mint authorization is already used");
        }

        ICollection collection = ICollection(authorization.collection);

        if (collection.owner() != authorization.owner) {
            revert BadRequest("Caller is not collection owner");
        }

        if (collection.getRuntimeKernel() != address(this)) {
            revert BadRequest("Collection runtime kernel mismatch");
        }

        if (collection.metadataFrozen()) {
            revert BadRequest("Collection metadata is frozen");
        }

        address signer = _policy().signer();

        if (!_verifySigner(authorization, signature, signer)) {
            revert BadRequest("The mint authorization signature is invalid");
        }
    }

    function mintToOwner(
        CollectionMintAuthorizationLib.CollectionMintAuthorization calldata authorization,
        bytes calldata signature
    ) external {
        _validateAuthorization(authorization, signature);

        sharedState.useMintAuthorization(
            authorization.collection,
            authorization.nonce
        );

        ICollection(authorization.collection).mint(
            authorization.owner,
            authorization.tokenId,
            authorization.quantity
        );

        ObservationHub.internalEmitEvent(
            COLLECTION_OWNER_MINTED,
            abi.encode(
                authorization.collection,
                authorization.owner,
                authorization.tokenId,
                authorization.quantity,
                authorization.nonce
            )
        );
    }
}
