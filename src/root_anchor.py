# Wilson's Terminal — Root Anchor
# A playful mathematical anchor rendering a glowing core in matplotlib.

import numpy as np
import matplotlib.pyplot as plt

def render_anchor():
    fig, ax = plt.subplots(figsize=(6, 6), subplot_kw={"projection": "polar"})
    
    theta = np.linspace(0, 2 * np.pi, 500)
    # Lissajous-like rosette pattern
    r = np.abs(np.sin(4 * theta)) * 0.8 + 0.2
    
    ax.plot(theta, r, color="#CDB4FF", linewidth=2.5, alpha=0.9, label="Anchor Core")
    ax.fill(theta, r, color="#7B2CBF", alpha=0.3)
    
    ax.set_facecolor("#0C0718")
    fig.patch.set_facecolor("#07040D")
    
    ax.set_rticks([0.2, 0.4, 0.6, 0.8])
    ax.grid(True, color="#3C1559", linestyle="--", alpha=0.5)
    ax.tick_params(colors="#F6EEFF", labelcolor="#F6EEFF")
    
    plt.title("WILSON ROOT ANCHOR STABLE", color="#F6EEFF", fontsize=12, pad=20, fontweight="bold")
    plt.show()

if __name__ == "__main__":
    render_anchor()