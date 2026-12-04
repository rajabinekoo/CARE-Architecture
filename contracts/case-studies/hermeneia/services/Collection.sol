// SPDX-License-Identifier: AGPL-3.0

pragma solidity 0.8.28;

import {ArchitecturalLink} from "../ArchitecturalLink.sol";
import {HermeneiaObservation as ObservationHub} from "../libraries/HermeneiaObservation.sol";

import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ERC1155} from "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";

contract HermeneiaCollection is ERC1155, Ownable, Initializable, ArchitecturalLink {
    bytes32 internal constant SET_URI = keccak256("SetURI");
    bytes32 internal constant MINT_BASE_URI_UPDATED =
        keccak256("MintBaseURIUpdated");
    bytes32 internal constant TRANSFER_BATCH = keccak256("TransferBatch");
    bytes32 internal constant TRANSFER_SINGLE = keccak256("TransferSingle");
    bytes32 internal constant APPROVAL_FOR_ALL = keccak256("ApprovalForAll");
    bytes32 internal constant TRANSFER_OWNERSHIP =
        keccak256("OwnershipTransferred");

    string public baseUri;
    string public mintBaseUri;
    bool public metadataFrozen;

    error Forbidden();
    error InvalidAddress();
    error AlreadyAssigned();
    error MetadataFrozen();
    error MetadataNotFrozen();

    modifier onlyOwnerOrRuntimeKernel() {
        if (_msgSender() != owner() && _msgSender() != runtimeKernel) {
            revert Forbidden();
        }
        _;
    }

    constructor() ERC1155("") Ownable(msg.sender) {
        _disableInitializers();
    }

    function initialize(
        address owner_,
        address runtimeKernel_,
        string calldata baseUri_
    ) external initializer {
        if (owner_ == address(0)) revert InvalidAddress();

        _transferOwnership(owner_);
        _setRuntimeKernel(runtimeKernel_);

        baseUri = baseUri_;
        mintBaseUri = baseUri_;
    }

    function mint(
        address account,
        uint256 id,
        uint256 amount
    ) public onlyRuntimeKernel {
        _mint(account, id, amount, bytes(""));

        ObservationHub.emitEvent(
            runtimeKernel,
            TRANSFER_SINGLE,
            abi.encode(_msgSender(), address(0), account, id, amount)
        );
    }

    function mintBatch(
        address account,
        uint256[] memory ids,
        uint256[] memory amounts
    ) public onlyRuntimeKernel {
        _mintBatch(account, ids, amounts, bytes(""));

        ObservationHub.emitEvent(
            runtimeKernel,
            TRANSFER_BATCH,
            abi.encode(_msgSender(), address(0), account, ids, amounts)
        );
    }

    function burn(address account, uint256 id, uint256 value) public {
        if (
            account != _msgSender() && !isApprovedForAll(account, _msgSender())
        ) {
            revert ERC1155MissingApprovalForAll(_msgSender(), account);
        }

        _burn(account, id, value);

        ObservationHub.emitEvent(
            runtimeKernel,
            TRANSFER_SINGLE,
            abi.encode(_msgSender(), account, address(0), id, value)
        );
    }

    function burnBatch(
        address account,
        uint256[] memory ids,
        uint256[] memory values
    ) public {
        if (
            account != _msgSender() && !isApprovedForAll(account, _msgSender())
        ) {
            revert ERC1155MissingApprovalForAll(_msgSender(), account);
        }

        _burnBatch(account, ids, values);

        ObservationHub.emitEvent(
            runtimeKernel,
            TRANSFER_BATCH,
            abi.encode(_msgSender(), account, address(0), ids, values)
        );
    }

    function safeTransferFrom(
        address from,
        address to,
        uint256 id,
        uint256 value,
        bytes memory data
    ) public override(ERC1155) {
        // OpenZeppelin 5.4.0 expresses this same guard inline.
        if (from != _msgSender() && !isApprovedForAll(from, _msgSender())) {
            revert ERC1155MissingApprovalForAll(_msgSender(), from);
        }
        _safeTransferFrom(from, to, id, value, data);

        ObservationHub.emitEvent(
            runtimeKernel,
            TRANSFER_SINGLE,
            abi.encode(_msgSender(), from, to, id, value)
        );
    }

    function safeBatchTransferFrom(
        address from,
        address to,
        uint256[] memory ids,
        uint256[] memory values,
        bytes memory data
    ) public override(ERC1155) {
        // OpenZeppelin 5.4.0 expresses this same guard inline.
        if (from != _msgSender() && !isApprovedForAll(from, _msgSender())) {
            revert ERC1155MissingApprovalForAll(_msgSender(), from);
        }
        _safeBatchTransferFrom(from, to, ids, values, data);

        ObservationHub.emitEvent(
            runtimeKernel,
            TRANSFER_BATCH,
            abi.encode(_msgSender(), from, to, ids, values)
        );
    }

    function setApprovalForAll(
        address operator,
        bool approved
    ) public override(ERC1155) {
        _setApprovalForAll(_msgSender(), operator, approved);

        ObservationHub.emitEvent(
            runtimeKernel,
            APPROVAL_FOR_ALL,
            abi.encode(_msgSender(), operator, approved)
        );
    }

    function transferOwnership(
        address newOwner
    ) public override(Ownable) onlyRuntimeKernel {
        if (newOwner == address(0)) revert OwnableInvalidOwner(address(0));

        address oldOwner = owner();

        _transferOwnership(newOwner);

        ObservationHub.emitEvent(
            runtimeKernel,
            TRANSFER_OWNERSHIP,
            abi.encode(oldOwner, newOwner)
        );
    }

    function freezeMetadata(
        string memory ipfsBaseUri
    ) public onlyOwnerOrRuntimeKernel {
        if (metadataFrozen) revert MetadataFrozen();
        if (keccak256(bytes(ipfsBaseUri)) == keccak256(bytes(baseUri))) {
            revert AlreadyAssigned();
        }

        string memory oldBaseUri = baseUri;

        baseUri = ipfsBaseUri;
        metadataFrozen = true;

        ObservationHub.emitEvent(
            runtimeKernel,
            SET_URI,
            abi.encode(oldBaseUri, ipfsBaseUri)
        );
    }

    function unfreezeMetadata() public onlyOwnerOrRuntimeKernel {
        if (!metadataFrozen) revert MetadataNotFrozen();

        string memory oldBaseUri = baseUri;

        baseUri = mintBaseUri;
        metadataFrozen = false;

        ObservationHub.emitEvent(
            runtimeKernel,
            SET_URI,
            abi.encode(oldBaseUri, mintBaseUri)
        );
    }

    function migrateBaseUri(
        string calldata newMintBaseUri
    ) external onlyRuntimeKernel {
        if (
            keccak256(bytes(newMintBaseUri)) ==
            keccak256(bytes(mintBaseUri))
        ) {
            return;
        }

        string memory previousMintBaseUri = mintBaseUri;
        bool activeBaseUriUpdated = !metadataFrozen;

        mintBaseUri = newMintBaseUri;

        if (activeBaseUriUpdated) {
            string memory oldBaseUri = baseUri;
            baseUri = newMintBaseUri;

            ObservationHub.emitEvent(
                runtimeKernel,
                SET_URI,
                abi.encode(oldBaseUri, newMintBaseUri)
            );
        }

        ObservationHub.emitEvent(
            runtimeKernel,
            MINT_BASE_URI_UPDATED,
            abi.encode(
                previousMintBaseUri,
                newMintBaseUri,
                activeBaseUriUpdated
            )
        );
    }

    function uri(
        uint256 tokenId
    ) public view virtual override returns (string memory) {
        return
            string(
                abi.encodePacked(
                    baseUri,
                    "/",
                    Strings.toHexString(uint160(address(this)), 20),
                    "/",
                    Strings.toString(tokenId),
                    ".json"
                )
            );
    }

    function supportsInterface(
        bytes4 interfaceId
    ) public view override(ERC1155) returns (bool) {
        return super.supportsInterface(interfaceId);
    }
}
