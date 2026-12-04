// SPDX-License-Identifier: AGPL-3.0
pragma solidity 0.8.28;

library CollectionMintAuthorizationLib {
    bytes32 internal constant AUTHORIZATION_TYPEHASH =
        keccak256(
            "CollectionMintAuthorization(uint256 nonce,uint256 expiration,address owner,address collection,uint256 tokenId,uint256 quantity)"
        );

    struct CollectionMintAuthorization {
        uint256 nonce;
        uint256 expiration;
        address owner;
        address collection;
        uint256 tokenId;
        uint256 quantity;
    }

    function structHash(
        CollectionMintAuthorization calldata authorization
    ) internal pure returns (bytes32) {
        return
            keccak256(
                abi.encode(
                    AUTHORIZATION_TYPEHASH,
                    authorization.nonce,
                    authorization.expiration,
                    authorization.owner,
                    authorization.collection,
                    authorization.tokenId,
                    authorization.quantity
                )
            );
    }
}
