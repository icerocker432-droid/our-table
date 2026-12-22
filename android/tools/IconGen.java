import javax.imageio.ImageIO;
import java.awt.*;
import java.awt.geom.*;
import java.awt.image.BufferedImage;
import java.io.File;

/**
 * Draws the launcher icon: a gold d20 on a dark slate plate.
 *
 * Both the legacy bitmaps and the adaptive-icon foregrounds are generated so the
 * APK needs no image assets in source control.
 */
public final class IconGen {
    private static final double[] ANGLES = {-90, -30, 30, 90, 150, 210};

    private static final String[][] LEGACY = {
        {"48", "mipmap-mdpi"},
        {"72", "mipmap-hdpi"},
        {"96", "mipmap-xhdpi"},
        {"144", "mipmap-xxhdpi"},
        {"192", "mipmap-xxxhdpi"},
    };

    private static final String[][] ADAPTIVE = {
        {"108", "drawable-mdpi"},
        {"162", "drawable-hdpi"},
        {"216", "drawable-xhdpi"},
        {"324", "drawable-xxhdpi"},
        {"432", "drawable-xxxhdpi"},
    };

    private IconGen() {}

    public static void main(String[] args) throws Exception {
        if (args.length < 1) {
            System.err.println("usage: IconGen <res-dir>");
            System.exit(2);
        }

        File res = new File(args[0]);
        for (String[] item : LEGACY) {
            int size = Integer.parseInt(item[0]);
            File dir = new File(res, item[1]);
            if (!dir.isDirectory() && !dir.mkdirs()) {
                throw new IllegalStateException("cannot create " + dir);
            }
            ImageIO.write(legacy(size, false), "png", new File(dir, "ic_launcher.png"));
            ImageIO.write(legacy(size, true), "png", new File(dir, "ic_launcher_round.png"));
        }

        for (String[] item : ADAPTIVE) {
            int size = Integer.parseInt(item[0]);
            File dir = new File(res, item[1]);
            if (!dir.isDirectory() && !dir.mkdirs()) {
                throw new IllegalStateException("cannot create " + dir);
            }
            ImageIO.write(foreground(size), "png", new File(dir, "ic_launcher_foreground.png"));
        }

        System.out.println("launcher icons written to " + res.getAbsolutePath());
    }

    private static BufferedImage legacy(int size, boolean circular) {
        BufferedImage image = new BufferedImage(size, size, BufferedImage.TYPE_INT_ARGB);
        Graphics2D g = graphics(image);

        Shape clip =
                circular
                        ? new Ellipse2D.Double(0, 0, size, size)
                        : new RoundRectangle2D.Double(
                                0, 0, size, size, size * 0.22, size * 0.22);
        g.setClip(clip);
        g.setPaint(
                new GradientPaint(
                        0, 0, new Color(0x17, 0x1C, 0x27), 0, size, new Color(0x0A, 0x0C, 0x12)));
        g.fill(new Rectangle2D.Double(0, 0, size, size));

        glow(g, size * 0.5, size * 0.5, size * 0.62);
        die(g, size * 0.5, size * 0.5, size * 0.31);
        g.dispose();
        return image;
    }

    private static BufferedImage foreground(int size) {
        BufferedImage image = new BufferedImage(size, size, BufferedImage.TYPE_INT_ARGB);
        Graphics2D g = graphics(image);
        glow(g, size * 0.5, size * 0.5, size * 0.46);
        // The safe zone of an adaptive foreground is 66 of 108 dp, so the die
        // stays well inside the mask on every launcher shape.
        die(g, size * 0.5, size * 0.5, size * 0.263);
        g.dispose();
        return image;
    }

    private static void glow(Graphics2D g, double cx, double cy, double radius) {
        float[] fractions = {0f, 0.55f, 1f};
        Color[] colors = {
            new Color(0xD9, 0xA4, 0x41, 52),
            new Color(0xD9, 0xA4, 0x41, 16),
            new Color(0xD9, 0xA4, 0x41, 0),
        };
        g.setPaint(
                new RadialGradientPaint(
                        new Point2D.Double(cx, cy), (float) radius, fractions, colors));
        g.fill(new Ellipse2D.Double(cx - radius, cy - radius, radius * 2, radius * 2));
    }

    private static void die(Graphics2D g, double cx, double cy, double r) {
        double[] xs = new double[6];
        double[] ys = new double[6];
        for (int i = 0; i < 6; i++) {
            double angle = Math.toRadians(ANGLES[i]);
            xs[i] = cx + Math.cos(angle) * r;
            ys[i] = cy + Math.sin(angle) * r;
        }

        Path2D hex = polygon(xs, ys);
        g.setPaint(
                new GradientPaint(
                        (float) (cx - r),
                        (float) (cy - r),
                        new Color(0xF6, 0xD8, 0x9A),
                        (float) (cx + r),
                        (float) (cy + r),
                        new Color(0xB2, 0x7E, 0x20)));
        g.fill(hex);

        g.setColor(new Color(0, 0, 0, 46));
        g.fill(polygon(new double[] {xs[0], xs[1], xs[2]}, new double[] {ys[0], ys[1], ys[2]}));
        g.fill(polygon(new double[] {xs[4], xs[5], xs[0]}, new double[] {ys[4], ys[5], ys[0]}));
        g.fill(polygon(new double[] {xs[2], xs[3], xs[4]}, new double[] {ys[2], ys[3], ys[4]}));

        Path2D face =
                polygon(
                        new double[] {xs[0], xs[2], xs[4]},
                        new double[] {ys[0], ys[2], ys[4]});
        g.setPaint(
                new GradientPaint(
                        (float) cx,
                        (float) (cy - r * 0.65),
                        new Color(0xFF, 0xF1, 0xCB),
                        (float) cx,
                        (float) (cy + r * 0.85),
                        new Color(0xE4, 0xB4, 0x54)));
        g.fill(face);

        g.setColor(new Color(0x0D, 0x10, 0x17));
        g.setStroke(
                new BasicStroke(
                        Math.max(1f, (float) (r * 0.072)),
                        BasicStroke.CAP_ROUND,
                        BasicStroke.JOIN_ROUND));
        g.draw(hex);
        g.draw(face);
    }

    private static Path2D polygon(double[] xs, double[] ys) {
        Path2D path = new Path2D.Double();
        path.moveTo(xs[0], ys[0]);
        for (int i = 1; i < xs.length; i++) path.lineTo(xs[i], ys[i]);
        path.closePath();
        return path;
    }

    private static Graphics2D graphics(BufferedImage image) {
        Graphics2D g = image.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        g.setRenderingHint(RenderingHints.KEY_STROKE_CONTROL, RenderingHints.VALUE_STROKE_PURE);
        g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
        return g;
    }
}
