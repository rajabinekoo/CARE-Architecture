// SPDX-License-Identifier: AGPL-3.0
pragma solidity 0.8.28;

library MarketplaceVoucherLib {
    bytes32 internal constant VOUCHER_TYPEHASH =
        keccak256(
            "MarketplaceVoucher(uint256 nonce,uint256 expiration,address seller,address buyer,address redeemer,address collection,uint256 tokenId,uint256 quantity,uint8 inventorySource,uint256 totalPrice,address currency)"
        );

    enum InventorySource {
        REAL,
        LAZY
    }

    struct MarketplaceVoucher {
        // control fields
        uint256 nonce;
        uint256 expiration;
        // parties
        address seller;
        address buyer;
        address redeemer;
        // asset fields
        address collection;
        uint256 tokenId;
        uint256 quantity;
        InventorySource inventorySource;
        // market fields
        uint256 totalPrice;
        address currency;
    }

    function structHash(
        MarketplaceVoucher calldata voucher
    ) internal pure returns (bytes32) {
        return
            keccak256(
                abi.encode(
                    VOUCHER_TYPEHASH,
                    voucher.nonce,
                    voucher.expiration,
                    voucher.seller,
                    voucher.buyer,
                    voucher.redeemer,
                    voucher.collection,
                    voucher.tokenId,
                    voucher.quantity,
                    uint8(voucher.inventorySource),
                    voucher.totalPrice,
                    voucher.currency
                )
            );
    }
}
