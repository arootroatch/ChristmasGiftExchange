import {escapeAttr} from "../../utils.js";
import tableStyles from '../../../assets/styles/exchange/components/table.module.css';

// Table roles on divs, because browsers stop treating a real <table> as one once CSS lays it out as a grid.
export function resultsGridTemplate({bodyId, rows = ""} = {}) {
  return `<div role="table" aria-label="Results">
      <div role="rowgroup">
        <div class="${tableStyles.resultsHeader}" role="row">
          <span role="columnheader">Giver</span>
          <span aria-hidden="true"></span>
          <span role="columnheader">Recipient</span>
        </div>
      </div>
      <div role="rowgroup"${bodyId ? ` id="${bodyId}"` : ""}>${rows}</div>
    </div>`;
}

export function resultRowTemplate({giver, recipient}, {className = "", style = ""} = {}) {
  return `<div class="${tableStyles.resultRow}${className ? ` ${className}` : ""}" role="row"${style ? ` style="${style}"` : ""}>
        <span role="cell">${escapeAttr(giver)}</span>
        <span class="${tableStyles.resultArrow}" aria-hidden="true">&#8594;</span>
        <span role="cell">${escapeAttr(recipient)}</span>
      </div>`;
}
