// SPDX-License-Identifier: Apache-2.0

const tableInterfaces = `

fn grid_object_address(node: &PlatformNode, bus: &UniqueName, id: Option<FullNodeId>) -> OwnedObjectAddress {
    id.map(|node_id| ObjectId::Node { adapter: node.adapter_id(), node: node_id }.to_address(bus))
        .unwrap_or_else(OwnedObjectAddress::null)
}

pub(crate) struct TableInterface {
    bus_name: OwnedUniqueName,
    node: PlatformNode,
}

impl TableInterface {
    pub fn new(bus_name: OwnedUniqueName, node: PlatformNode) -> Self {
        Self { bus_name, node }
    }

    fn cell(&self, row: i32, column: i32) -> fdo::Result<Option<FullNodeId>> {
        self.node.list_grid_cell_at(row, column).map_err(|error| crate::util::map_error_from_node(&self.node, error))
    }
}

#[interface(name = "org.a11y.atspi.Table")]
impl TableInterface {
    #[zbus(property)]
    fn n_rows(&self) -> fdo::Result<i32> {
        self.node.list_grid_size().map(|size| size.0)
            .map_err(|error| crate::util::map_error_from_node(&self.node, error))
    }

    #[zbus(property)]
    fn n_columns(&self) -> fdo::Result<i32> {
        self.node.list_grid_size().map(|size| size.1)
            .map_err(|error| crate::util::map_error_from_node(&self.node, error))
    }

    #[zbus(property)]
    fn caption(&self) -> OwnedObjectAddress { OwnedObjectAddress::null() }

    #[zbus(property)]
    fn summary(&self) -> OwnedObjectAddress { OwnedObjectAddress::null() }

    // This interface describes the cell matrix. ListView selection is expressed
    // on rows and checkboxes, with a separate SelectionChanged notification.
    #[zbus(property)]
    fn n_selected_rows(&self) -> i32 { 0 }

    #[zbus(property)]
    fn n_selected_columns(&self) -> i32 { 0 }

    fn get_accessible_at(&self, row: i32, column: i32) -> fdo::Result<(OwnedObjectAddress,)> {
        Ok((grid_object_address(&self.node, &self.bus_name, self.cell(row, column)?),))
    }

    fn get_index_at(&self, row: i32, column: i32) -> fdo::Result<i32> {
        Ok(if self.cell(row, column)?.is_some() { row } else { -1 })
    }

    fn get_row_at_index(&self, index: i32) -> fdo::Result<i32> {
        self.get_index_at(index, 0)
    }

    fn get_column_at_index(&self, index: i32) -> fdo::Result<i32> {
        Ok(if self.cell(index, 0)?.is_some() { 0 } else { -1 })
    }

    fn get_row_extent_at(&self, row: i32, column: i32) -> fdo::Result<i32> {
        Ok(i32::from(self.cell(row, column)?.is_some()))
    }

    fn get_column_extent_at(&self, row: i32, column: i32) -> fdo::Result<i32> {
        self.get_row_extent_at(row, column)
    }

    fn get_row_header(&self, _row: i32) -> (OwnedObjectAddress,) { (OwnedObjectAddress::null(),) }
    fn get_column_header(&self, _column: i32) -> (OwnedObjectAddress,) { (OwnedObjectAddress::null(),) }
    fn get_row_description(&self, _row: i32) -> &str { "" }
    fn get_column_description(&self, _column: i32) -> &str { "" }
    fn get_selected_rows(&self) -> Vec<i32> { Vec::new() }
    fn get_selected_columns(&self) -> Vec<i32> { Vec::new() }
    fn is_row_selected(&self, _row: i32) -> bool { false }
    fn is_column_selected(&self, _column: i32) -> bool { false }
    fn is_selected(&self, _row: i32, _column: i32) -> bool { false }
    fn add_row_selection(&self, _row: i32) -> bool { false }
    fn add_column_selection(&self, _column: i32) -> bool { false }
    fn remove_row_selection(&self, _row: i32) -> bool { false }
    fn remove_column_selection(&self, _column: i32) -> bool { false }

    #[zbus(out_args("success", "row", "column", "row_extent", "column_extent", "selected"))]
    fn get_row_column_extents_at_index(&self, index: i32) -> fdo::Result<(bool, i32, i32, i32, i32, bool)> {
        Ok(if self.cell(index, 0)?.is_some() {
            (true, index, 0, 1, 1, false)
        } else {
            (false, -1, -1, 0, 0, false)
        })
    }
}

pub(crate) struct TableCellInterface {
    bus_name: OwnedUniqueName,
    node: PlatformNode,
}

impl TableCellInterface {
    pub fn new(bus_name: OwnedUniqueName, node: PlatformNode) -> Self {
        Self { bus_name, node }
    }

    fn coordinate(&self) -> fdo::Result<(i32, FullNodeId)> {
        self.node.list_grid_cell_coordinate().map_err(|error| crate::util::map_error_from_node(&self.node, error))
    }
}

#[interface(name = "org.a11y.atspi.TableCell")]
impl TableCellInterface {
    #[zbus(property)]
    fn row_span(&self) -> i32 { 1 }

    #[zbus(property)]
    fn column_span(&self) -> i32 { 1 }

    #[zbus(property)]
    fn position(&self) -> fdo::Result<(i32, i32)> {
        let (row, _) = self.coordinate()?;
        Ok((row, 0))
    }

    #[zbus(property)]
    fn table(&self) -> fdo::Result<OwnedObjectAddress> {
        let (_, owner) = self.coordinate()?;
        Ok(grid_object_address(&self.node, &self.bus_name, Some(owner)))
    }

    // Chromium's ATK bridge and libatspi exchange four integers for this call.
    #[zbus(out_args("row", "column", "row_span", "column_span"))]
    fn get_row_column_span(&self) -> fdo::Result<(i32, i32, i32, i32)> {
        let (row, _) = self.coordinate()?;
        Ok((row, 0, 1, 1))
    }

    fn get_row_header_cells(&self) -> Vec<OwnedObjectAddress> { Vec::new() }
    fn get_column_header_cells(&self) -> Vec<OwnedObjectAddress> { Vec::new() }
}
`;

export const listViewAtspiTableExtensions = {
  'i-slint-backend-winit': [
    ['accesskit.rs', '            if item.retain_accessibility_when_clipped() {',
      `            if item.retain_accessibility_when_clipped()
                || (cfg!(target_os = "linux") && Self::grid_owner_and_key(item).is_some()
                    && item.is_visible_or_clipped_by_flickable())
            {`],
  ],
  accesskit_atspi_common: [
    ['src/node.rs', '#[derive(Clone)]\npub struct PlatformNode {',
      `pub(crate) fn is_list_grid(node: &NodeRef<'_>) -> bool {
    node.role() == Role::Grid && node.data().row_count().is_some() && node.data().column_count() == Some(1)
}

fn list_grid_for_row<'a>(row: &NodeRef<'a>) -> Option<NodeRef<'a>> {
    if row.role() != Role::Row {
        return None;
    }
    row.filtered_parent(&filter).filter(is_list_grid)
}

fn list_grid_for_cell<'a>(cell: &NodeRef<'a>) -> Option<NodeRef<'a>> {
    if cell.role() != Role::GridCell {
        return None;
    }
    list_grid_for_row(&cell.filtered_parent(&filter)?)
}

fn list_grid_cells<'a>(grid: &NodeRef<'a>) -> impl Iterator<Item = NodeRef<'a>> + use<'a> {
    grid.filtered_children(filter)
        .filter(|row| row.role() == Role::Row)
        .filter_map(|row| row.filtered_children(filter).find(|cell| cell.role() == Role::GridCell))
}

#[derive(Clone)]
pub struct PlatformNode {`],
    ['src/node.rs', '        if self.supports_text() {\n            interfaces.insert(Interface::Text);',
      `        if is_list_grid(self.0) {
            interfaces.insert(Interface::Table);
        }
        if list_grid_for_cell(self.0).is_some() {
            interfaces.insert(Interface::TableCell);
        }
        if self.supports_text() {
            interfaces.insert(Interface::Text);`],
    ['src/node.rs', 'impl PlatformNode {',
      `impl PlatformNode {
    pub fn has_list_view_selection(&self) -> bool {
        self.resolve(|node| Ok(node.data().is_list_view_grid())).unwrap_or(false)
    }

    pub fn list_grid_child_selected(&self, index: i32) -> Option<bool> {
        self.resolve(|node| {
            if !node.data().is_list_view_grid() {
                return Ok(None);
            }
            let selected = usize::try_from(index).ok()
                .and_then(|index| node.filtered_children(filter).nth(index))
                .is_some_and(|child| child.is_selected() == Some(true));
            Ok(Some(selected))
        }).ok().flatten()
    }

    pub fn list_grid_size(&self) -> Result<(i32, i32)> {
        self.resolve(|grid| {
            if !is_list_grid(&grid) {
                return Err(Error::UnsupportedInterface);
            }
            // AT-SPI Table coordinates index the exposed cells; the logical
            // collection extent is already published as an object attribute.
            let rows = i32::try_from(list_grid_cells(&grid).count()).map_err(|_| Error::TooManyChildren)?;
            Ok((rows, i32::from(rows != 0)))
        })
    }

    pub fn list_grid_cell_at(&self, row: i32, column: i32) -> Result<Option<FullNodeId>> {
        self.resolve(|grid| {
            if !is_list_grid(&grid) {
                return Err(Error::UnsupportedInterface);
            }
            if row < 0 || column != 0 {
                return Ok(None);
            }
            Ok(list_grid_cells(&grid).nth(row as usize).map(|cell| cell.id()))
        })
    }

    pub fn list_grid_cell_coordinate(&self) -> Result<(i32, FullNodeId)> {
        self.resolve(|cell| {
            let grid = list_grid_for_cell(&cell).ok_or(Error::UnsupportedInterface)?;
            let index = list_grid_cells(&grid).position(|candidate| candidate.id() == cell.id())
                .ok_or(Error::UnsupportedInterface)?;
            let row = i32::try_from(index).map_err(|_| Error::TooManyChildren)?;
            Ok((row, grid.id()))
        })
    }
`],
    ['src/adapter.rs', '        if !node.is_item_like() {',
      `        // A selected grid row reports its own state and a parent notification.
        // The general Selection membership query remains independent.
        if node.role() == accesskit::Role::Row {
            if let Some(grid) = node.filtered_parent(&filter).filter(crate::node::is_list_grid) {
                self.enqueue_selection_changed_if_needed_parent(grid);
            }
        }
        if !node.is_item_like() {`],
  ],
  accesskit_unix: [
    ['src/atspi/interfaces/selection.rs', 'use accesskit_atspi_common::PlatformNode;',
      'use accesskit_atspi_common::{FullNodeId, PlatformNode};'],
    ['src/atspi/interfaces/selection.rs', 'use zbus::{fdo, interface, names::OwnedUniqueName};',
      'use zbus::{fdo, interface, names::{OwnedUniqueName, UniqueName}};'],
    ['src/atspi/interfaces/selection.rs',
      '    fn get_selected_child(&self, selected_child_index: i32) -> fdo::Result<(OwnedObjectAddress,)> {',
      `    fn get_selected_child(&self, selected_child_index: i32) -> fdo::Result<(OwnedObjectAddress,)> {
        if self.node.has_list_view_selection() {
            return Ok((OwnedObjectAddress::null(),));
        }`],
    // Chromium skips grid rows for Selection mutations. The bulk calls succeed
    // with no eligible children, while indexed mutation calls return false.
    ...[
      ['select_child(&self, child_index: i32)', false],
      ['deselect_selected_child(&self, selected_child_index: i32)', false],
      ['deselect_child(&self, child_index: i32)', false],
      ['select_all(&self)', true],
      ['clear_selection(&self)', true],
    ].map(([method, reply]) => {
      const signature = `    fn ${method} -> fdo::Result<bool> {`;
      return ['src/atspi/interfaces/selection.rs', signature, `${signature}
        if self.node.has_list_view_selection() {
            return Ok(${reply});
        }`];
    }),
    ['src/atspi/interfaces/selection.rs', '    fn is_child_selected(&self, child_index: i32) -> fdo::Result<bool> {',
      `    fn is_child_selected(&self, child_index: i32) -> fdo::Result<bool> {
        if let Some(selected) = self.node.list_grid_child_selected(child_index) {
            return Ok(selected);
        }`],
    ['src/atspi/interfaces/selection.rs', 'fn map_child_index(index: i32) -> fdo::Result<usize> {',
      tableInterfaces + '\nfn map_child_index(index: i32) -> fdo::Result<usize> {'],
    ['src/atspi/bus.rs', '        if new_interfaces.contains(Interface::Text) {',
      `        if new_interfaces.contains(Interface::Table) {
            self.register_interface(&path, TableInterface::new(bus_name.clone(), node.clone()))
                .await?;
        }
        if new_interfaces.contains(Interface::TableCell) {
            self.register_interface(&path, TableCellInterface::new(bus_name.clone(), node.clone()))
                .await?;
        }
        if new_interfaces.contains(Interface::Text) {`],
    ['src/atspi/bus.rs', '        if old_interfaces.contains(Interface::Text) {',
      `        if old_interfaces.contains(Interface::Table) {
            self.unregister_interface::<TableInterface>(&path).await?;
        }
        if old_interfaces.contains(Interface::TableCell) {
            self.unregister_interface::<TableCellInterface>(&path).await?;
        }
        if old_interfaces.contains(Interface::Text) {`],
  ],
};
