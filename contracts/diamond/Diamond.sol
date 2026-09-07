// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IDiamondCut} from "./interfaces/IDiamondCut.sol";
import {LibDiamond} from "./libraries/LibDiamond.sol";

/// @title Diamond
/// @notice EIP-2535-oriented baseline entry point used by the evaluation harness.
contract Diamond {
    /// @dev ERC-2535 requires every external-function change, including the
    ///      initial deployment cut, to be represented by a DiamondCut event.
    event DiamondCut(
        IDiamondCut.FacetCut[] diamondCut,
        address init,
        bytes initCalldata
    );

    constructor(address owner, address diamondCutFacet) payable {
        LibDiamond.setContractOwner(owner);

        bytes4[] memory selectors = new bytes4[](1);
        selectors[0] = IDiamondCut.diamondCut.selector;
        LibDiamond.addFunctions(diamondCutFacet, selectors);

        IDiamondCut.FacetCut[] memory initialCut = new IDiamondCut.FacetCut[](1);
        initialCut[0] = IDiamondCut.FacetCut({
            facetAddress: diamondCutFacet,
            action: IDiamondCut.FacetCutAction.Add,
            functionSelectors: selectors
        });
        emit DiamondCut(initialCut, address(0), "");
    }

    fallback() external payable {
        LibDiamond.DiamondStorage storage ds = LibDiamond.diamondStorage();
        address facet = ds.selectorToFacet[msg.sig];
        if (facet == address(0)) {
            revert LibDiamond.SelectorDoesNotExist(msg.sig);
        }

        assembly ("memory-safe") {
            calldatacopy(0, 0, calldatasize())
            let result := delegatecall(gas(), facet, 0, calldatasize(), 0, 0)
            returndatacopy(0, 0, returndatasize())
            switch result
            case 0 {
                revert(0, returndatasize())
            }
            default {
                return(0, returndatasize())
            }
        }
    }

    receive() external payable {}
}
