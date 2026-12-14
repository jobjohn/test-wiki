"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { cn } from "@/lib/utils";

export interface TagGraphData {
  nodes: { id: string; label: string; kind: "page" | "tag"; href: string }[];
  links: [string, string][];
}

const COLORS = { page: 0x94a3b8, tag: 0x8b5cf6 };

function labelCanvas(text: string, color: string): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const font = "500 40px system-ui, sans-serif";
  ctx.font = font;
  canvas.width = Math.ceil(ctx.measureText(text).width) + 8;
  canvas.height = 52;
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textBaseline = "middle";
  ctx.fillText(text, 4, 26);
  return canvas;
}

function labelSprite(text: string, color: string): THREE.Sprite {
  const canvas = labelCanvas(text, color);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
  sprite.scale.set(canvas.width / 10, canvas.height / 10, 1);
  return sprite;
}

/** ページとタグのつながりを、three.js の 3D 空間に力学モデルで並べて表示する。ドラッグで回転、ホイールで拡大、クリックで開く */
export function TagGraph({ data, className }: { data: TagGraphData; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      const notice = document.createElement("div");
      notice.className = "flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground";
      notice.textContent = "この環境では 3D グラフを表示できません。下のタグ一覧からページを開けます。";
      el.appendChild(notice);
      return () => notice.remove();
    }
    const width = el.clientWidth || 1;
    const height = el.clientHeight || 1;
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(width, height);
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.add(new THREE.AmbientLight(0xffffff, 1.5), new THREE.DirectionalLight(0xffffff, 2));
    const camera = new THREE.PerspectiveCamera(60, width / height, 1, 5000);
    camera.position.z = 50 + 25 * Math.sqrt(data.nodes.length);
    camera.add(new THREE.PointLight(0xffffff, 1));
    scene.add(camera);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    const baseAutoRotate = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    controls.autoRotate = baseAutoRotate;
    controls.autoRotateSpeed = 0.6;

    const index = new Map(data.nodes.map((n, i) => [n.id, i]));
    const edges = data.links.flatMap(([a, b]) => (index.has(a) && index.has(b) ? [[index.get(a)!, index.get(b)!]] : []));
    const degree = data.nodes.map(() => 0);
    for (const [a, b] of edges) {
      degree[a]++;
      degree[b]++;
    }

    let textColor = getComputedStyle(el).color;
    const sphere = new THREE.SphereGeometry(1, 24, 16);
    const materials = { page: new THREE.MeshStandardMaterial({ color: COLORS.page }), tag: new THREE.MeshStandardMaterial({ color: COLORS.tag }) };
    const meshes = data.nodes.map((node, i) => {
      const mesh = new THREE.Mesh(sphere, materials[node.kind]);
      mesh.scale.setScalar((node.kind === "tag" ? 3 : 2) + Math.sqrt(degree[i]) * 0.8);
      mesh.position.randomDirection().multiplyScalar(Math.random() * 10 * Math.sqrt(data.nodes.length));
      mesh.userData.href = node.href;
      mesh.userData.label = node.label;
      const label = labelSprite(node.label, textColor);
      label.position.y = 1.6;
      label.scale.divideScalar(mesh.scale.x);
      mesh.add(label);
      scene.add(mesh);
      return mesh;
    });
    const linePositions = new Float32Array(edges.length * 6);
    const lineGeometry = new THREE.BufferGeometry();
    lineGeometry.setAttribute("position", new THREE.BufferAttribute(linePositions, 3));
    const lineMaterial = new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.5 });
    scene.add(new THREE.LineSegments(lineGeometry, lineMaterial));

    // 表示モード（ライト／ダーク）が切り替わったらラベルの文字色を描き直す
    const syncLabelColor = () => {
      const nextColor = getComputedStyle(el).color;
      if (nextColor === textColor) return;
      textColor = nextColor;
      for (const mesh of meshes) {
        const sprite = mesh.children[0] as THREE.Sprite;
        const canvas = labelCanvas(mesh.userData.label as string, textColor);
        const nextTex = new THREE.CanvasTexture(canvas);
        nextTex.colorSpace = THREE.SRGBColorSpace;
        sprite.material.map?.dispose();
        sprite.material.map = nextTex;
        sprite.material.needsUpdate = true;
      }
    };
    const themeObserver = new MutationObserver(syncLabelColor);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });

    // 力学モデル: 点どうしは反発し、線はばねで引き合い、全体は中心へ寄る。alpha が下がりきったら止める
    // shortcut: 反発は全ペアの総当たり（O(n²)）。数千ページで重くなったら Barnes-Hut などに替える
    const velocity = data.nodes.map(() => new THREE.Vector3());
    const d = new THREE.Vector3();
    let alpha = 1;
    const tick = () => {
      const p = meshes.map((m) => m.position);
      for (let i = 0; i < p.length; i++) {
        for (let j = i + 1; j < p.length; j++) {
          d.subVectors(p[i], p[j]);
          const f = (300 * alpha) / Math.max(d.lengthSq(), 1);
          d.normalize().multiplyScalar(f);
          velocity[i].add(d);
          velocity[j].sub(d);
        }
      }
      for (const [a, b] of edges) {
        d.subVectors(p[b], p[a]);
        d.multiplyScalar(((d.length() - 25) / Math.max(d.length(), 1)) * 0.05 * alpha);
        velocity[a].add(d);
        velocity[b].sub(d);
      }
      p.forEach((pos, i) => {
        velocity[i].addScaledVector(pos, -0.005 * alpha).multiplyScalar(0.6);
        pos.add(velocity[i]);
      });
      edges.forEach(([a, b], k) => {
        p[a].toArray(linePositions, k * 6);
        p[b].toArray(linePositions, k * 6 + 3);
      });
      lineGeometry.attributes.position.needsUpdate = true;
      lineGeometry.computeBoundingSphere();
      alpha *= 0.99;
    };
    tick();

    renderer.setAnimationLoop(() => {
      if (alpha > 0.005) tick();
      controls.update();
      renderer.render(scene, camera);
    });

    // クリック（ドラッグでの回転とは区別する）で、そのページ・タグを開く（球・ラベル文字の両方に対応）
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const hitHref = (e: PointerEvent): string | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const obj = raycaster.intersectObjects(meshes, true)[0]?.object;
      let cur: THREE.Object3D | null | undefined = obj;
      while (cur) {
        if (typeof cur.userData.href === "string") return cur.userData.href;
        cur = cur.parent;
      }
      return null;
    };
    let down = { x: 0, y: 0 };
    const onDown = (e: PointerEvent) => {
      if (e.button === 0) down = { x: e.clientX, y: e.clientY };
    };
    const onUp = (e: PointerEvent) => {
      if (e.button !== 0) return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
      const href = hitHref(e);
      if (href) router.push(href);
    };
    const onMove = (e: PointerEvent) => {
      const over = hitHref(e);
      renderer.domElement.style.cursor = over ? "pointer" : "grab";
      controls.autoRotate = baseAutoRotate && !over;
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);
    renderer.domElement.addEventListener("pointermove", onMove);

    const resize = new ResizeObserver(() => {
      if (!el.clientWidth || !el.clientHeight) return;
      camera.aspect = el.clientWidth / el.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(el.clientWidth, el.clientHeight);
    });
    resize.observe(el);

    return () => {
      themeObserver.disconnect();
      resize.disconnect();
      renderer.setAnimationLoop(null);
      controls.dispose();
      for (const mesh of meshes) {
        const label = mesh.children[0] as THREE.Sprite;
        label.material.map?.dispose();
        label.material.dispose();
      }
      sphere.dispose();
      materials.page.dispose();
      materials.tag.dispose();
      lineGeometry.dispose();
      lineMaterial.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [data, router]);

  return (
    <div
      ref={ref}
      role="img"
      aria-label={`ページとタグのつながりの 3D グラフ（${data.nodes.length} 個）。タグ一覧からも開けます`}
      className={cn("h-[60vh] min-h-80 w-full touch-none overflow-hidden rounded-xl border bg-card text-foreground", className)}
    />
  );
}
