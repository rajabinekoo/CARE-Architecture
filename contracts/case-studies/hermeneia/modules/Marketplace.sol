// SPDX-License-Identifier: AGPL-3.0
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC1155} from "@openzeppelin/contracts/token/ERC1155/IERC1155.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {HermeneiaReentrancyGuard} from "../HermeneiaReentrancyGuard.sol";

import {EIP712Lib} from "../libraries/EIP712Lib.sol";
import {ICollection} from "../interfaces/ICollection.sol";
import {HermeneiaObservation as ObservationHub} from "../libraries/HermeneiaObservation.sol";
import {MarketplaceVoucherLib} from "../libraries/MarketplaceVoucherLib.sol";
import {HermeneiaModule} from "../HermeneiaModule.sol";
import {HermeneiaState} from "../HermeneiaState.sol";

contract HermeneiaMarketplace is HermeneiaModule, HermeneiaReentrancyGuard {
    using SafeERC20 for IERC20;
    using MarketplaceVoucherLib for MarketplaceVoucherLib.MarketplaceVoucher;

    bytes32 internal constant VOUCHER_REDEEMED = keccak256("VoucherRedeemed");
    string internal constant SIGNING_DOMAIN = "Hermeneia-Protocol-Marketplace";
    string internal constant SIGNATURE_VERSION = "1";

    error BadRequest(string message);

    constructor(HermeneiaState state_) HermeneiaModule(state_) {}

    // =============================================================
    //                         EIP-712
    // =============================================================

    function _verifySigner(
        MarketplaceVoucherLib.MarketplaceVoucher calldata voucher,
        bytes calldata voucherSignature,
        address expectedSigner
    ) internal view returns (bool) {
        bytes32 domain = EIP712Lib.domainSeparator(
            SIGNING_DOMAIN,
            SIGNATURE_VERSION,
            address(this)
        );

        bytes32 digest = EIP712Lib.typedDataHash(domain, voucher.structHash());

        return EIP712Lib.recover(digest, voucherSignature) == expectedSigner;
    }

    // =============================================================
    //                         EIP-20
    // =============================================================

    function _transferCurrency(
        address currency,
        address seller,
        address buyer,
        uint256 totalPrice
    ) internal {
        if (totalPrice == 0) return;

        (address feeReceiver, uint256 feeBps) = _policy().marketplaceFee();

        uint256 feeAmount = _feeAmount(totalPrice, feeBps);
        uint256 sellerAmount = totalPrice - feeAmount;

        IERC20 token = IERC20(currency);

        if (sellerAmount != 0) {
            token.safeTransferFrom(buyer, seller, sellerAmount);
        }

        if (feeAmount != 0) {
            token.safeTransferFrom(buyer, feeReceiver, feeAmount);
        }
    }

    /// @dev The original Hermeneia fee calculation (floor rounding).
    function _feeAmount(uint256 totalPrice, uint256 feeBps) internal pure virtual returns (uint256) {
        return (totalPrice * feeBps) / 10_000;
    }

    function implementationVersion() external pure virtual returns (uint256) { return 1; }

    // =============================================================
    //                       VALIDATION
    // =============================================================

    function _validateVoucher(
        MarketplaceVoucherLib.MarketplaceVoucher calldata voucher,
        bytes calldata voucherSignature
    ) internal view {
        if (
            voucher.currency == address(0) || voucher.currency.code.length == 0
        ) {
            revert BadRequest("Invalid currency");
        }

        if (voucher.expiration < block.timestamp) {
            revert BadRequest("The voucher is expired");
        }

        if (voucher.seller == address(0)) {
            revert BadRequest("Invalid seller");
        }

        if (voucher.buyer == address(0)) {
            revert BadRequest("Invalid buyer");
        }

        if (voucher.seller == voucher.buyer) {
            revert BadRequest("Seller and buyer must differ");
        }

        if (
            voucher.collection == address(0) ||
            voucher.collection.code.length == 0
        ) {
            revert BadRequest("Invalid collection");
        }

        if (voucher.tokenId == 0) {
            revert BadRequest("Invalid tokenId");
        }

        if (voucher.quantity == 0) {
            revert BadRequest("Invalid quantity");
        }

        if (
            sharedState.isVoucherBurned(
                voucher.collection,
                voucher.nonce
            )
        ) {
            revert BadRequest("The voucher is already used");
        }

        if (
            voucher.redeemer != voucher.seller &&
            voucher.redeemer != voucher.buyer
        ) {
            revert BadRequest("Invalid redeemer");
        }

        if (msg.sender != voucher.redeemer) {
            revert BadRequest("Voucher must be redeemed by redeemer");
        }

        address signer = _policy().signer();

        if (!_verifySigner(voucher, voucherSignature, signer)) {
            revert BadRequest("The voucher signature is invalid");
        }
    }

    // =============================================================
    //                    ASSET VALIDATION
    // =============================================================

    function _validateRealAsset(
        address collection,
        address seller,
        uint256 tokenId,
        uint256 quantity
    ) internal view {
        uint256 balance = IERC1155(collection).balanceOf(seller, tokenId);

        if (balance < quantity) revert BadRequest("Insufficient asset balance");

        bool approved = IERC1155(collection).isApprovedForAll(
            seller,
            address(this)
        );

        if (!approved) revert BadRequest("Insufficient asset allowance");
    }

    function _validateLazyAsset(
        address collection,
        address seller
    ) internal view {
        ICollection target = ICollection(collection);

        if (target.owner() != seller) {
            revert BadRequest("Seller is not collection owner");
        }

        if (target.getRuntimeKernel() != address(this)) {
            revert BadRequest("Collection runtime kernel mismatch");
        }

        if (target.metadataFrozen()) {
            revert BadRequest("Collection metadata is frozen");
        }
    }

    function _validateERC20(
        address currency,
        address buyer,
        uint256 amount
    ) internal view {
        if (amount == 0) return;

        IERC20 token = IERC20(currency);

        if (token.balanceOf(buyer) < amount) {
            revert BadRequest("Insufficient currency balance");
        }

        if (token.allowance(buyer, address(this)) < amount) {
            revert BadRequest("Insufficient currency allowance");
        }
    }

    // =============================================================
    //                         REDEEM
    // =============================================================

    function redeem(
        MarketplaceVoucherLib.MarketplaceVoucher calldata voucher,
        bytes calldata voucherSignature
    ) external nonReentrant {
        _validateVoucher(voucher, voucherSignature);
        _validateERC20(voucher.currency, voucher.buyer, voucher.totalPrice);

        if (
            voucher.inventorySource ==
            MarketplaceVoucherLib.InventorySource.LAZY
        ) {
            _validateLazyAsset(voucher.collection, voucher.seller);
        } else if (
            voucher.inventorySource ==
            MarketplaceVoucherLib.InventorySource.REAL
        ) {
            _validateRealAsset(
                voucher.collection,
                voucher.seller,
                voucher.tokenId,
                voucher.quantity
            );
        } else {
            revert BadRequest("Invalid inventory source");
        }

        sharedState.burnVoucher(voucher.collection, voucher.nonce);

        if (
            voucher.inventorySource ==
            MarketplaceVoucherLib.InventorySource.LAZY
        ) {
            ICollection(voucher.collection).mint(
                voucher.buyer,
                voucher.tokenId,
                voucher.quantity
            );
        } else {
            IERC1155(voucher.collection).safeTransferFrom(
                voucher.seller,
                voucher.buyer,
                voucher.tokenId,
                voucher.quantity,
                bytes("")
            );
        }

        _transferCurrency(
            voucher.currency,
            voucher.seller,
            voucher.buyer,
            voucher.totalPrice
        );

        ObservationHub.internalEmitEvent(
            VOUCHER_REDEEMED,
            abi.encode(
                voucher.collection,
                voucher.tokenId,
                voucher.nonce,
                voucher.seller,
                voucher.buyer,
                voucher.quantity,
                voucher.totalPrice,
                voucher.currency,
                uint8(voucher.inventorySource),
                voucher.redeemer
            )
        );
    }
}
