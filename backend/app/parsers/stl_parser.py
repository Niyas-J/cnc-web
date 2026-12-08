"""STL 3D mesh parser and orthographic / Z-slice projection extractor using trimesh."""
from __future__ import annotations

import io
import uuid
from typing import Dict, List, Optional, Tuple

import numpy as np
import trimesh
from shapely.geometry import Polygon
from shapely.ops import unary_union

from ..models import OutlinePolygon, Point2D, STLExtractionOptions, TraceSegment


def parse_stl(
    stl_bytes: bytes,
    layer_id: str,
    options: Optional[STLExtractionOptions] = None,
) -> Tuple[List[TraceSegment], List[OutlinePolygon], Dict[str, object], List[str]]:
    """Parse an STL 3D mesh and extract a user-selectable orthographic projection or Z-slice.

    Important: Arbitrary 3D meshes are never automatically interpreted as electrical PCB traces.
    """
    opts = options or STLExtractionOptions()
    warnings: List[str] = [
        "STL is a 3D surface mesh and does not contain electrical net, pad, or Gerber layer data.",
        "Only verified orthographic/slice geometry should be used for CNC drawing or outline paths.",
    ]

    mesh = trimesh.load(io.BytesIO(stl_bytes), file_type="stl")
    if isinstance(mesh, trimesh.Scene):
        mesh = trimesh.util.concatenate(list(mesh.geometry.values()))

    bounds = mesh.bounds  # [[minx, miny, minz], [maxx, maxy, maxz]]
    dims = bounds[1] - bounds[0]

    # Select projection axes
    verts = mesh.vertices.copy()
    if opts.projection_axis == "z_bottom":
        verts[:, 2] = -verts[:, 2]
        proj_2d = verts[:, :2]
        normals_axis = -mesh.face_normals[:, 2]
    elif opts.projection_axis == "x_side":
        proj_2d = verts[:, [1, 2]]
        normals_axis = mesh.face_normals[:, 0]
    elif opts.projection_axis == "y_side":
        proj_2d = verts[:, [0, 2]]
        normals_axis = mesh.face_normals[:, 1]
    else:  # z_top
        proj_2d = verts[:, :2]
        normals_axis = mesh.face_normals[:, 2]

    traces: List[TraceSegment] = []
    outlines: List[OutlinePolygon] = []

    if opts.extract_mode == "z_slice":
        z_level = opts.slice_z_mm if opts.slice_z_mm is not None else float((bounds[0][2] + bounds[1][2]) / 2.0)
        section = mesh.section(plane_origin=[0, 0, z_level], plane_normal=[0, 0, 1])
        if section is not None:
            slice_2d, _ = section.to_2D()
            for poly in slice_2d.polygons_full:
                ext_pts = [Point2D(x=round(float(x), 4), y=round(float(y), 4)) for x, y in poly.exterior.coords]
                outlines.append(OutlinePolygon(id=str(uuid.uuid4()), layer_id=layer_id, points=ext_pts, closed=True))
                for interior in poly.interiors:
                    in_pts = [Point2D(x=round(float(x), 4), y=round(float(y), 4)) for x, y in interior.coords]
                    traces.append(TraceSegment(id=str(uuid.uuid4()), layer_id=layer_id, points=in_pts, width=0.3))
        else:
            warnings.append(f"No intersection found at Z={z_level:.2f} mm.")
    else:
        # Project top-facing triangles (or all triangles for silhouette) into 2D shapely union
        polys: List[Polygon] = []
        faces = mesh.faces
        limit = min(len(faces), 12000)
        if len(faces) > limit:
            warnings.append(f"Mesh has {len(faces)} triangles; projected first {limit} faces for performance.")
        for fi in range(limit):
            if opts.extract_mode == "top_surface_edges" and normals_axis[fi] < 0.5:
                continue
            tri = proj_2d[faces[fi]]
            p = Polygon(tri)
            if p.is_valid and p.area > 1e-4:
                polys.append(p)

        if polys:
            merged = unary_union(polys)
            geoms = [merged] if merged.geom_type == "Polygon" else list(getattr(merged, "geoms", []))
            for g in geoms:
                if g.geom_type != "Polygon":
                    continue
                ext_pts = [Point2D(x=round(float(x), 4), y=round(float(y), 4)) for x, y in g.exterior.coords]
                outlines.append(OutlinePolygon(id=str(uuid.uuid4()), layer_id=layer_id, points=ext_pts, closed=True))
                for interior in g.interiors:
                    in_pts = [Point2D(x=round(float(x), 4), y=round(float(y), 4)) for x, y in interior.coords]
                    traces.append(TraceSegment(id=str(uuid.uuid4()), layer_id=layer_id, points=in_pts, width=0.3))
        else:
            warnings.append("No upward-facing surface triangles found along selected projection axis.")

    meta = {
        "triangle_count": int(len(mesh.faces)),
        "vertex_count": int(len(mesh.vertices)),
        "mesh_size_x_mm": round(float(dims[0]), 2),
        "mesh_size_y_mm": round(float(dims[1]), 2),
        "mesh_size_z_mm": round(float(dims[2]), 2),
        "projection_axis": opts.projection_axis,
        "extract_mode": opts.extract_mode,
    }
    return traces, outlines, meta, warnings
