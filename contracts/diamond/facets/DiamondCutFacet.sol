// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IDiamondCut} from "../interfaces/IDiamondCut.sol";
import {LibDiamond} from "../libraries/LibDiamond.sol";

contract DiamondCutFacet is IDiamondCut {
    function diamondCut(
        FacetCut[] calldata diamondCut_,
        address init,
        bytes calldata initCalldata
    ) external {
        LibDiamond.enforceIsContractOwner();

        for (uint256 i; i < diamondCut_.length; ++i) {
            FacetCut calldata cut = diamondCut_[i];

            if (cut.action == FacetCutAction.Add) {
                LibDiamond.addFunctions(cut.facetAddress, cut.functionSelectors);
            } else if (cut.action == FacetCutAction.Replace) {
                LibDiamond.replaceFunctions(cut.facetAddress, cut.functionSelectors);
            } else {
                if (cut.facetAddress != address(0)) revert LibDiamond.InvalidFacet();
                LibDiamond.removeFunctions(cut.functionSelectors);
            }
        }

        emit DiamondCut(diamondCut_, init, initCalldata);
        LibDiamond.initializeDiamondCut(init, initCalldata);
    }
}
