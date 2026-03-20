/**
 * Ultimate Hologram UI (Web Port)
 */

class Smoother {
    constructor(alpha = 0.5) {
        this.alpha = alpha;
        this.value = null;
    }

    update(newValue) {
        if (!this.value) {
            this.value = [...newValue];
        } else {
            this.value[0] = newValue[0] * this.alpha + this.value[0] * (1.0 - this.alpha);
            this.value[1] = newValue[1] * this.alpha + this.value[1] * (1.0 - this.alpha);
        }
        return [Math.round(this.value[0]), Math.round(this.value[1])];
    }
}

class UltimateHologram {
    constructor(canvasCtx, canvasElement) {
        this.ctx = canvasCtx;
        this.canvasElement = canvasElement;
        
        this.objects = [];
        this.currentShapeType = 'cube';
        this.trashArea = {x: 0, y: 0, w: 150, h: 100}; 
        
        this.smoothers = {'Right': new Smoother(0.3), 'Left': new Smoother(0.3)};
        
        this.state = {
            heldObjIdx: -1,
            editObjIdx: -1,
            vertexIdx: -1,
            modeLeft: 'idle',
            prevRPos: null
        };
        
        this.frameCount = 0;
        
        // Template Geometries
        this.templates = {
            'cube': {
                verts: [[-1,-1,-1], [1,-1,-1], [1,1,-1], [-1,1,-1], [-1,-1,1], [1,-1,1], [1,1,1], [-1,1,1]],
                faces: [[0,1,2,3], [4,5,6,7], [0,4,7,3], [1,5,6,2], [0,1,5,4], [3,2,6,7]]
            },
            'pyramid': {
                verts: [[-1,-1,-1], [1,-1,-1], [1,1,-1], [-1,1,-1], [0,0,1]],
                faces: [[0,1,2,3], [0,1,4], [1,2,4], [2,3,4], [3,0,4]]
            }
        };
    }

    createObject(shapeType, pos) {
        let tmpl = this.templates[shapeType];
        this.objects.push({
            type: shapeType,
            pos: [...pos],
            baseScale: 70.0,
            scale: 70.0,
            verts: JSON.parse(JSON.stringify(tmpl.verts)),
            faces: tmpl.faces,
            rot: [0.5, 0.5],
            isHeld: false
        });
    }

    project(obj, renderPos) {
        let points2d = [];
        let ax = obj.rot[0], ay = obj.rot[1];
        
        let cosAx = Math.cos(ax), sinAx = Math.sin(ax);
        let cosAy = Math.cos(ay), sinAy = Math.sin(ay);
        
        for (let v of obj.verts) {
            // rotate X
            let y1 = v[1]*cosAx - v[2]*sinAx;
            let z1 = v[1]*sinAx + v[2]*cosAx;
            let x1 = v[0];
            
            // rotate Y
            let x2 = x1*cosAy + z1*sinAy;
            let z2 = -x1*sinAy + z1*cosAy;
            let y2 = y1;
            
            let px = Math.round(x2 * obj.scale + renderPos[0]);
            let py = Math.round(y2 * obj.scale + renderPos[1]);
            points2d.push([px, py]);
        }
        return points2d;
    }

    drawScene(handsStr) {
        this.frameCount++;
        let hands = handsStr;
        this.updateInteraction(hands);
        this.drawUI();
        
        for (let i = 0; i < this.objects.length; i++) {
            let obj = this.objects[i];
            let renderPos = [...obj.pos];
            
            // Idle Floating Animation
            if (!obj.isHeld && this.state.editObjIdx !== i) {
                renderPos[1] += Math.sin(this.frameCount * 0.04) * 10;
                obj.scale = obj.baseScale + Math.sin(this.frameCount * 0.02) * 2;
                obj.rot[1] += 0.005;
            }
            
            let points2d = this.project(obj, renderPos);
            let ctx = this.ctx;
            
            // Holographic Rendering (Neon Magenta)
            ctx.strokeStyle = "rgba(255, 0, 255, 1)";     // Garis Neon Magenta
            ctx.fillStyle = "rgba(60, 0, 60, 0.45)";      // Fill Ungu Gelap Semi Transparan
            ctx.lineWidth = 2;
            ctx.lineJoin = 'round';
            
            for (let face of obj.faces) {
                ctx.beginPath();
                for (let k = 0; k < face.length; k++) {
                    let pt = points2d[face[k]];
                    if (k === 0) ctx.moveTo(pt[0], pt[1]);
                    else ctx.lineTo(pt[0], pt[1]);
                }
                ctx.closePath();
                ctx.fill();
                ctx.stroke();
            }
            
            // Highlight vertex editing mode
            let leftHand = hands['Left'];
            if (leftHand) {
                for (let p of points2d) {
                    let dist = Math.hypot(leftHand.pos[0] - p[0], leftHand.pos[1] - p[1]);
                    ctx.beginPath();
                    if (dist < 25) {
                        ctx.fillStyle = "rgba(0, 255, 255, 1)"; // Kuning jika dekat
                        ctx.arc(p[0], p[1], 8, 0, 2*Math.PI);
                    } else {
                        ctx.fillStyle = "rgba(255, 200, 255, 1)"; // Putih biasa
                        ctx.arc(p[0], p[1], 3, 0, 2*Math.PI);
                    }
                    ctx.fill();
                }
            }
        }
    }

    updateInteraction(hands) {
        let rHand = hands['Right'];
        let lHand = hands['Left'];

        // --- RIGHT HAND LOGIC: Move & Rotate ---
        if (rHand && rHand.pinching) {
            let cx = rHand.pos[0], cy = rHand.pos[1];
            
            if (this.state.heldObjIdx === -1) {
                // Check UI Panel Click
                if (cy < 80) {
                    if (cx > 20 && cx < 120) this.currentShapeType = 'cube';
                    else if (cx > 140 && cx < 260) this.currentShapeType = 'pyramid';
                    else if (cx > 280 && cx < 340) {
                        // Prevent multi click spawning instantly
                        if (this.frameCount % 10 === 0) {
                           let scX = this.canvasElement.width / 2;
                           let scY = this.canvasElement.height / 2;
                           this.createObject(this.currentShapeType, [scX, scY]); 
                        }
                    }
                } else {
                    // Check Object Hit
                    for (let i = this.objects.length - 1; i >= 0; i--) {
                        let obj = this.objects[i];
                        if (Math.hypot(cx - obj.pos[0], cy - obj.pos[1]) < obj.scale) {
                            this.state.heldObjIdx = i;
                            obj.isHeld = true;
                            this.state.prevRPos = [cx, cy];
                            break;
                        }
                    }
                }
            } else {
                let obj = this.objects[this.state.heldObjIdx];
                obj.pos[0] = cx;
                obj.pos[1] = cy;
                
                if (this.state.prevRPos) {
                    let dx = cx - this.state.prevRPos[0];
                    let dy = cy - this.state.prevRPos[1];
                    obj.rot[1] += dx * 0.015;
                    obj.rot[0] -= dy * 0.015;
                }
                this.state.prevRPos = [cx, cy];
            }
        } else {
            // Released Right Hand Drag
            if (this.state.heldObjIdx !== -1) {
                let obj = this.objects[this.state.heldObjIdx];
                let tx = this.trashArea.x, ty = this.trashArea.y, tw = this.trashArea.w, th = this.trashArea.h;
                
                // If dropped in Trash Area
                if (obj.pos[0] > tx && obj.pos[0] < tx+tw && obj.pos[1] > ty && obj.pos[1] < ty+th) {
                    this.objects.splice(this.state.heldObjIdx, 1);
                } else {
                    obj.isHeld = false;
                }
                this.state.heldObjIdx = -1;
                this.state.prevRPos = null;
            }
        }

        // --- LEFT HAND LOGIC: Edit Vertex & Resize ---
        if (lHand && lHand.pinching) {
            let cx = lHand.pos[0], cy = lHand.pos[1];
            
            if (this.state.modeLeft === 'idle') {
                let foundVertex = false;
                for (let i = this.objects.length - 1; i >= 0; i--) {
                    let obj = this.objects[i];
                    let points2d = this.project(obj, obj.pos);
                    for (let vId = 0; vId < points2d.length; vId++) {
                        if (Math.hypot(cx - points2d[vId][0], cy - points2d[vId][1]) < 30) {
                            this.state.editObjIdx = i;
                            this.state.vertexIdx = vId;
                            this.state.modeLeft = 'vertex';
                            foundVertex = true;
                            break;
                        }
                    }
                    if (foundVertex) break;
                }
                
                if (!foundVertex) {
                    for (let i = this.objects.length - 1; i >= 0; i--) {
                        let obj = this.objects[i];
                        let distToCenter = Math.hypot(cx - obj.pos[0], cy - obj.pos[1]);
                        if (distToCenter < obj.scale * 1.5) {
                            this.state.editObjIdx = i;
                            this.state.modeLeft = 'resize';
                            break;
                        }
                    }
                }
            }
            
            let idx = this.state.editObjIdx;
            if (idx !== -1 && idx < this.objects.length) {
                let obj = this.objects[idx];
                if (this.state.modeLeft === 'vertex') {
                    // Update vertex shape
                    let relX = (cx - obj.pos[0]) / obj.scale;
                    let relY = (cy - obj.pos[1]) / obj.scale;
                    obj.verts[this.state.vertexIdx][0] = relX;
                    obj.verts[this.state.vertexIdx][1] = relY;
                } else if (this.state.modeLeft === 'resize') {
                    // Resize scale
                    let distToCenter = Math.hypot(cx - obj.pos[0], cy - obj.pos[1]);
                    let newScale = Math.max(20, Math.min(distToCenter, 250));
                    obj.baseScale = newScale;
                    obj.scale = newScale;
                }
            }
        } else {
            this.state.modeLeft = 'idle';
            this.state.editObjIdx = -1;
            this.state.vertexIdx = -1;
        }
    }

    drawUI() {
        let ctx = this.ctx;
        
        ctx.font = "bold 16px Arial";
        ctx.fillStyle = "rgba(255, 200, 100, 1)";
        ctx.fillText("RIGHT HAND (Blue): Move & Rotate", 20, this.canvasElement.height - 50);
        ctx.fillStyle = "rgba(100, 200, 255, 1)";
        ctx.fillText("LEFT HAND (Red): Resize & Edit Shape", 20, this.canvasElement.height - 20);
        
        // Menu Panels
        ctx.fillStyle = "rgba(50, 0, 50, 1)";
        ctx.fillRect(20, 20, 100, 50);
        ctx.fillStyle = "rgba(255, 0, 255, 1)";
        ctx.font = "bold 20px Arial";
        ctx.fillText("CUBE", 40, 53);
        ctx.lineWidth = this.currentShapeType === 'cube' ? 4 : 2;
        ctx.strokeRect(20, 20, 100, 50);

        ctx.fillStyle = "rgba(50, 0, 50, 1)";
        ctx.fillRect(140, 20, 120, 50);
        ctx.fillStyle = "rgba(255, 0, 255, 1)";
        ctx.fillText("PYRA", 170, 53);
        ctx.lineWidth = this.currentShapeType === 'pyramid' ? 4 : 2;
        ctx.strokeRect(140, 20, 120, 50);

        ctx.strokeStyle = "rgba(0, 255, 0, 1)";
        ctx.lineWidth = 2;
        ctx.strokeRect(280, 20, 60, 50);
        ctx.fillStyle = "rgba(0, 255, 0, 1)";
        ctx.font = "bold 35px Arial";
        ctx.fillText("+", 298, 58);

        // Update Trash bounds based on responsive canvas
        let t = this.trashArea;
        t.w = 150; t.h = 100;
        t.x = this.canvasElement.width - t.w - 30; 
        t.y = this.canvasElement.height - t.h - 30;

        ctx.fillStyle = "rgba(100, 0, 0, 1)";
        ctx.fillRect(t.x, t.y, t.w, t.h);
        ctx.strokeStyle = "rgba(255, 0, 0, 1)";
        ctx.strokeRect(t.x, t.y, t.w, t.h);
        ctx.fillStyle = "rgba(255, 0, 0, 1)";
        ctx.font = "bold 24px Arial";
        ctx.fillText("DELETE", t.x + 25, t.y + 57);
    }
}


/* MAIN EXECUTION */

const videoElement = document.getElementsByClassName('input_video')[0];
const canvasElement = document.getElementsByClassName('output_canvas')[0];
const canvasCtx = canvasElement.getContext('2d');

let hologramApp = null;

// Initialize MediaPipe Hands
const hands = new Hands({locateFile: (file) => {
  return `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`;
}});

hands.setOptions({
  maxNumHands: 2,
  modelComplexity: 1,
  minDetectionConfidence: 0.8,
  minTrackingConfidence: 0.7
});

hands.onResults((results) => {
    // Dynamic canvas resize
    if (!hologramApp || canvasElement.width !== window.innerWidth || canvasElement.height !== window.innerHeight) {
        canvasElement.width = window.innerWidth;
        canvasElement.height = window.innerHeight;
        if (!hologramApp) {
            hologramApp = new UltimateHologram(canvasCtx, canvasElement);
        }
    }

    canvasCtx.save();
    canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);
    
    // Draw mirrored video background for parity with selfie mechanics
    // We flip X axis for context so image gets rendered flipped.
    canvasCtx.translate(canvasElement.width, 0);
    canvasCtx.scale(-1, 1);
    if(results.image){
        canvasCtx.drawImage(results.image, 0, 0, canvasElement.width, canvasElement.height);
    }
    // Restore normal context immediately
    canvasCtx.restore();

    // The dark overlay (adds holographic feel)
    canvasCtx.fillStyle = "rgba(0, 0, 0, 0.75)";
    canvasCtx.fillRect(0, 0, canvasElement.width, canvasElement.height);

    let parsedHands = {'Right': null, 'Left': null};

    if (results.multiHandLandmarks && results.multiHandedness) {
        for (let i = 0; i < results.multiHandLandmarks.length; i++) {
            let landmarks = results.multiHandLandmarks[i];
            
            let labelStr = results.multiHandedness[i].label; // MediaPipe classifies physical hand correctly from un-mirrored feed
            // Since we pass un-mirrored video to MediaPipe, 'Right' IS the physical Right hand.
            let logicLabel = labelStr;

            let w = canvasElement.width;
            let h = canvasElement.height;

            // X-coord mapped against flipped camera feed
            let rawCx = (1.0 - landmarks[8].x) * w; 
            let rawCy = landmarks[8].y * h;
            
            let smoothPos = hologramApp.smoothers[logicLabel].update([rawCx, rawCy]);

            let tx = (1.0 - landmarks[4].x) * w;
            let ty = landmarks[4].y * h;
            
            let dist = Math.hypot(tx - smoothPos[0], ty - smoothPos[1]);
            let isPinching = dist < 45;

            parsedHands[logicLabel] = {
                pos: smoothPos,
                pinching: isPinching,
                raw_lms: landmarks
            };

            // Visualize Hand Location
            let ctx = canvasCtx;
            let color = logicLabel === 'Right' ? "rgba(50, 150, 255, 1)" : "rgba(255, 50, 50, 1)";
            
            ctx.fillStyle = color;
            ctx.font = "bold 20px Arial";
            ctx.fillText(logicLabel[0], smoothPos[0] - 15, smoothPos[1] - 25);

            let cursorCol = isPinching ? "rgba(0, 255, 0, 1)" : color;
            ctx.fillStyle = cursorCol;
            ctx.beginPath();
            ctx.arc(smoothPos[0], smoothPos[1], 8, 0, 2*Math.PI);
            ctx.fill();
        }
    }

    if (hologramApp) {
        hologramApp.drawScene(parsedHands);
    }
});

const camera = new Camera(videoElement, {
  onFrame: async () => {
    await hands.send({image: videoElement});
  },
  width: 1280,
  height: 720
});

// Prompt Start
setTimeout(() => {
    camera.start();
}, 500);

// Basic UI setup fallback text
canvasElement.width = window.innerWidth;
canvasElement.height = window.innerHeight;
canvasCtx.font = "30px Arial";
canvasCtx.fillStyle = "white";
canvasCtx.fillText("Loading MediaPipe Hologram Web UI...", 100, 100);
canvasCtx.fillText("Please allow webcam permissions.", 100, 150);
